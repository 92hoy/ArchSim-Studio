/**
 * Stateless Streamable HTTP MCP 서버.
 * 현행 스펙 2026-07-28(요청별 _meta, server/discover)과 initialize 기반 이전 버전을 같은 엔드포인트에서 지원한다.
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */
import { isAllowedMcpOrigin } from './origin';
import { TOOLS } from './tools';

export const MODERN_VERSION = '2026-07-28';
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18'] as const;
const SUPPORTED_VERSIONS: readonly string[] = [MODERN_VERSION, ...LEGACY_VERSIONS];
const SERVER_INFO = { name: 'archsim-studio', version: '0.1.0' };
const CAPABILITIES = { tools: {} };
const INSTRUCTIONS = 'Design loop: get_preset_architecture, then parse_and_validate_architecture, simulate_architecture and verify_architecture_patch. All numbers are comparative approximations, not vendor quotes.';
const CACHE_HINT = { ttlMs: 3_600_000, cacheScope: 'public' };
const META = 'io.modelcontextprotocol/';

const PREFLIGHT_HEADERS = {
  'access-control-allow-methods': 'POST',
  'access-control-allow-headers': 'accept, content-type, last-event-id, mcp-method, mcp-name, mcp-protocol-version, mcp-session-id',
  'access-control-max-age': '86400',
};

const CODE = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603, HEADER_MISMATCH: -32020, UNSUPPORTED_VERSION: -32022, /** 스펙 예약 범위 밖의 애플리케이션 코드 */ RATE_LIMITED: 429 } as const;
/** 프로토콜 버전과 무관하게 HTTP 상태로도 알리는 오류 */
const TRANSPORT_CODES: readonly number[] = [CODE.HEADER_MISMATCH, CODE.UNSUPPORTED_VERSION, CODE.RATE_LIMITED];

type Id = string | number | null;
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    /** 2026-07-28에서 사용하는 HTTP 상태. 이전 버전은 JSON-RPC 오류를 200으로 돌려준다. */
    readonly modernStatus = 200,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

const errorMessage = (id: Id | undefined, code: number, message: string, data?: unknown) => ({
  jsonrpc: '2.0',
  ...(id === undefined ? {} : { id }),
  error: { code, message, ...(data === undefined ? {} : { data }) },
});
const reject = (status: number, id: Id | undefined, code: number, message: string, data?: unknown) => Response.json(errorMessage(id, code, message, data), { status });

export interface McpOptions {
  /** tools/call 실행 직전에 호출한다. false면 429로 거절한다. */
  allowToolCall(): Promise<boolean>;
}

export const rejectLargeBody = (request: Request) => withCors(request, () => reject(413, null, CODE.INVALID_REQUEST, 'Request body exceeds 64KB'));
export const handleMcp = (request: Request, options: McpOptions) => withCors(request, () => handlePost(request, options));

/** Origin을 검증하고, 허용된 Origin에만 CORS 헤더를 붙인다. Origin이 없는 서버·CLI 요청은 그대로 처리한다. */
async function withCors(request: Request, respond: () => Response | Promise<Response>): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin === null) return respond();
  if (!isAllowedMcpOrigin(origin)) return reject(403, undefined, CODE.INVALID_REQUEST, 'Origin not allowed');
  const response = request.method === 'OPTIONS' ? new Response(null, { status: 204, headers: PREFLIGHT_HEADERS }) : await respond();
  response.headers.set('access-control-allow-origin', origin);
  response.headers.append('vary', 'Origin');
  return response;
}

async function handlePost(request: Request, { allowToolCall }: McpOptions): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });

  let message: unknown;
  try {
    message = JSON.parse(await request.text());
  } catch {
    return reject(400, null, CODE.PARSE, 'Parse error');
  }
  if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || !isValidId(message.id)) {
    return reject(400, null, CODE.INVALID_REQUEST, 'Invalid Request: expected a single JSON-RPC 2.0 request or notification');
  }
  const { method, id } = message;
  // 알림에는 응답하지 않는다. 처리할 상태도 없다.
  if (id === undefined) return new Response(null, { status: 202 });
  const requestId = id as Id;

  let modern = false;
  try {
    if (message.params !== undefined && !isObject(message.params)) throw new RpcError(CODE.INVALID_PARAMS, 'params must be an object', 400);
    const params = message.params ?? {};
    modern = negotiateEra(request.headers, method, params);
    if (method === 'tools/call' && !(await allowToolCall())) throw new RpcError(CODE.RATE_LIMITED, 'Rate limit exceeded. Retry in 60 seconds', 429);
    const result = modern ? withModernFields(handleModern(method, params)) : handleLegacy(method, params);
    return Response.json({ jsonrpc: '2.0', id: requestId, result });
  } catch (error) {
    if (error instanceof RpcError) {
      const status = modern || TRANSPORT_CODES.includes(error.code) ? error.modernStatus : 200;
      const response = reject(status, requestId, error.code, error.message, error.data);
      if (error.code === CODE.RATE_LIMITED) response.headers.set('retry-after', '60');
      return response;
    }
    console.error(JSON.stringify({ event: 'mcp_error', method, name: error instanceof Error ? error.name : 'unknown' }));
    return reject(modern ? 500 : 200, requestId, CODE.INTERNAL, 'Internal error');
  }
}

const isValidId = (id: unknown) => id === undefined || typeof id === 'string' || Number.isInteger(id);

/** 요청이 2026-07-28 방식이면 true. 버전 선언이 없으면 initialize 기반 클라이언트로 본다. */
function negotiateEra(headers: Headers, method: string, params: Json): boolean {
  if (method === 'initialize') return false;
  const meta = isObject(params._meta) ? params._meta : {};
  const header = headers.get('mcp-protocol-version');
  const declared = meta[`${META}protocolVersion`];
  if (declared !== undefined && header !== declared) throw new RpcError(CODE.HEADER_MISMATCH, 'Header mismatch: MCP-Protocol-Version does not match _meta', 400);
  if (header !== null && !SUPPORTED_VERSIONS.includes(header)) {
    throw new RpcError(CODE.UNSUPPORTED_VERSION, 'Unsupported protocol version', 400, { supported: SUPPORTED_VERSIONS, requested: header });
  }
  return header === MODERN_VERSION && validateModernHeaders(headers, method, params);
}

function validateModernHeaders(headers: Headers, method: string, params: Json): true {
  if (headers.get('mcp-method') !== method) throw new RpcError(CODE.HEADER_MISMATCH, 'Header mismatch: Mcp-Method does not match method', 400);
  if (method === 'tools/call' && decodeHeader(headers.get('mcp-name')) !== params.name) throw new RpcError(CODE.HEADER_MISMATCH, 'Header mismatch: Mcp-Name does not match params.name', 400);
  return true;
}

function decodeHeader(value: string | null): string | null {
  const encoded = /^=\?base64\?(.*)\?=$/.exec(value ?? '')?.[1];
  if (encoded === undefined) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0)));
  } catch {
    return null;
  }
}

function handleModern(method: string, params: Json): Json {
  const meta = isObject(params._meta) ? params._meta : {};
  if (typeof meta[`${META}protocolVersion`] !== 'string' || !isObject(meta[`${META}clientCapabilities`])) {
    throw new RpcError(CODE.INVALID_PARAMS, 'params._meta must include protocolVersion and clientCapabilities', 400);
  }
  switch (method) {
    case 'server/discover':
      return { supportedVersions: SUPPORTED_VERSIONS, capabilities: CAPABILITIES, instructions: INSTRUCTIONS, ...CACHE_HINT };
    case 'tools/list':
      return { ...listTools(), ...CACHE_HINT };
    case 'tools/call':
      return callTool(params);
    default:
      throw new RpcError(CODE.METHOD_NOT_FOUND, `Method not found: ${method}`, 404);
  }
}

const withModernFields = (result: Json): Json => ({ resultType: 'complete', ...result, _meta: { [`${META}serverInfo`]: SERVER_INFO } });

function handleLegacy(method: string, params: Json): Json {
  switch (method) {
    case 'initialize': {
      const requested = params.protocolVersion;
      if (typeof requested !== 'string') throw new RpcError(CODE.INVALID_PARAMS, 'protocolVersion is required');
      const protocolVersion = LEGACY_VERSIONS.find((v) => v === requested) ?? LEGACY_VERSIONS[0];
      return { protocolVersion, capabilities: CAPABILITIES, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return listTools();
    case 'tools/call':
      return callTool(params);
    default:
      throw new RpcError(CODE.METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

const listTools = () => ({ tools: TOOLS.map((t) => t.describe()) });

function callTool(params: Json): Json {
  const tool = TOOLS.find((t) => t.name === params.name);
  if (!tool) throw new RpcError(CODE.INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
  if (params.arguments !== undefined && !isObject(params.arguments)) throw new RpcError(CODE.INVALID_PARAMS, 'arguments must be an object');
  return { ...tool.call(params.arguments ?? {}) };
}
