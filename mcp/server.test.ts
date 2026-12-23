import { PRESETS } from '@shared/dsl';
import { describe, expect, it, vi } from 'vitest';
import app from '../worker/index';

const { spec, workload } = PRESETS['commerce-500k'];
type Rpc = { id?: unknown; result?: any; error?: { code: number; data?: any } };
const send = async (body: unknown, headers: Record<string, string> = {}) => {
  const res = await app.request('/mcp', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }, {});
  const text = await res.text();
  return { status: res.status, text, body: (text ? JSON.parse(text) : {}) as Rpc };
};
const legacy = (method: string, params?: unknown) => send({ jsonrpc: '2.0', id: 1, method, params }, { 'mcp-protocol-version': '2025-11-25' });
const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
const modern = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  send(
    { jsonrpc: '2.0', id: 'a', method, params: { _meta: META, ...params } },
    { 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}), ...headers },
  );
const tool = async (name: string, args: unknown) => (await legacy('tools/call', { name, arguments: args })).body.result;

describe('전송 계층', () => {
  it('GET과 DELETE는 405', async () => {
    for (const method of ['GET', 'DELETE']) {
      const res = await app.request('/mcp', { method }, {});
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
    }
  });
  it('허용하지 않은 Origin은 403', async () => {
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    for (const origin of ['https://evil.example', 'null', 'http://archsim-studio.hoy9209.workers.dev', 'https://archsim-studio.hoy9209.workers.dev.evil.example']) expect((await send(ping, { origin })).status).toBe(403);
    for (const origin of ['https://archsim-studio.hoy9209.workers.dev', 'http://localhost:6274']) expect((await send(ping, { origin })).status).toBe(200);
  });
  it('허용된 Origin에만 preflight와 CORS 헤더를 준다', async () => {
    const request = (method: string, headers: Record<string, string>, body?: string) => app.request('/mcp', { method, headers, body }, {});
    const origin = 'http://localhost:6274';
    const preflight = await request('OPTIONS', { origin, 'access-control-request-method': 'POST' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('mcp-protocol-version');
    const large = 'x'.repeat(65 * 1024);
    for (const body of ['{', large, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })]) {
      const res = await request('POST', { origin }, body);
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('vary')).toContain('Origin');
    }
    const denied = await request('OPTIONS', { origin: 'https://evil.example' });
    expect(denied.status).toBe(403);
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    expect((await request('OPTIONS', {})).status).toBe(405);
  });
  it('tools/call만 별도 키로 제한한다', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const env = { RATE_LIMITER: { limit } as unknown as RateLimit };
    const post = (method: string, params?: object) =>
      app.request('/mcp', { method: 'POST', headers: { 'cf-connecting-ip': '1.2.3.4' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, env);
    expect((await post('tools/list')).status).toBe(200);
    expect(limit).not.toHaveBeenCalled();
    const res = await post('tools/call', { name: 'get_preset_architecture', arguments: { id: 'url-shortener' } });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(await res.json()).toMatchObject({ id: 1, error: { code: 429 } });
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: 'mcp:1.2.3.4' });
  });
  it('파싱 오류, 배치, 잘못된 요청, 과대 본문', async () => {
    expect(await send('{')).toMatchObject({ status: 400, body: { id: null, error: { code: -32700 } } });
    for (const bad of [[{ jsonrpc: '2.0', id: 1, method: 'ping' }], { id: 1, method: 'ping' }, { jsonrpc: '2.0', id: null, method: 'ping' }, { jsonrpc: '2.0', id: 1, result: {} }]) {
      expect(await send(bad)).toMatchObject({ status: 400, body: { error: { code: -32600 } } });
    }
    expect((await send('x'.repeat(65 * 1024))).status).toBe(413);
  });
  it('알림은 본문 없는 202', async () => expect(await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).toMatchObject({ status: 202, text: '' }));
});

describe('initialize 기반 이전 버전', () => {
  it.each([
    ['2025-06-18', '2025-06-18'],
    ['2025-11-25', '2025-11-25'],
    ['2024-11-05', '2025-11-25'],
  ])('%s 요청 -> %s 협상', async (requested, protocolVersion) => {
    const { status, body } = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: requested, capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    expect(status).toBe(200);
    expect(body.result).toMatchObject({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'archsim-studio' } });
  });
  it('ping, 알 수 없는 메서드와 Tool', async () => {
    expect((await legacy('ping')).body).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    expect(await legacy('nope')).toMatchObject({ status: 200, body: { error: { code: -32601 } } });
    expect((await legacy('tools/call', { name: 'nope' })).body.error!.code).toBe(-32602);
    expect((await legacy('tools/call', { name: 'get_preset_architecture', arguments: [] })).body.error!.code).toBe(-32602);
    expect((await legacy('initialize', {})).body.error!.code).toBe(-32602);
  });
  it('버전 헤더가 없어도 tools/list가 동작한다', async () => {
    const { body } = await send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(body.result.tools.map((t: { name: string }) => t.name)).toEqual(['parse_and_validate_architecture', 'simulate_architecture', 'verify_architecture_patch', 'get_preset_architecture']);
    for (const t of body.result.tools) expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(body.result.tools[1].inputSchema.properties).toHaveProperty('spec.properties.nodes');
  });
});

describe('2026-07-28', () => {
  it('server/discover와 tools/list', async () => {
    expect(await modern('server/discover')).toMatchObject({
      status: 200,
      body: { id: 'a', result: { resultType: 'complete', supportedVersions: ['2026-07-28', '2025-11-25', '2025-06-18'], cacheScope: 'public', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'archsim-studio' } } } },
    });
    expect((await modern('tools/list')).body.result).toMatchObject({ resultType: 'complete', ttlMs: expect.any(Number) });
  });
  it('tools/call은 헤더를 검증한다', async () => {
    const params = { name: 'get_preset_architecture', arguments: { id: 'url-shortener' } };
    expect((await modern('tools/call', params)).body.result).toMatchObject({ resultType: 'complete', isError: false });
    expect((await modern('tools/call', params, { 'mcp-name': `=?base64?${btoa(params.name)}?=` })).status).toBe(200);
    const mismatches: Record<string, string>[] = [{ 'mcp-name': 'other' }, { 'mcp-name': '=?base64?%?=' }, { 'mcp-method': 'tools/list' }, { 'mcp-protocol-version': '2025-11-25' }];
    for (const headers of mismatches) {
      expect(await modern('tools/call', params, headers)).toMatchObject({ status: 400, body: { error: { code: -32020 } } });
    }
  });
  it('버전, 메타데이터, 제거된 메서드 오류', async () => {
    expect(await send({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'mcp-protocol-version': '1900-01-01' })).toMatchObject({
      status: 400,
      body: { error: { code: -32022, data: { requested: '1900-01-01', supported: expect.arrayContaining(['2026-07-28']) } } },
    });
    expect(await modern('tools/list', { _meta: {} })).toMatchObject({ status: 400, body: { error: { code: -32602 } } });
    expect(await modern('ping')).toMatchObject({ status: 404, body: { error: { code: -32601 } } });
  });
});

describe('Tool', () => {
  it('프리셋 -> 검증 -> 시뮬레이션', async () => {
    const { preset } = (await tool('get_preset_architecture', { id: 'commerce-500k' })).structuredContent;
    expect(preset).toEqual(PRESETS['commerce-500k']);
    expect((await tool('parse_and_validate_architecture', { spec: preset.spec })).structuredContent.ok).toBe(true);
    const sim = await tool('simulate_architecture', { spec, workload, killed: ['order-db'] });
    expect(sim.structuredContent).toMatchObject({ ok: true, result: { syncAlive: false }, diagnoses: [{ code: 'SYNC_OUTAGE' }] });
    expect(JSON.parse(sim.content[0].text)).toEqual(sim.structuredContent);
  });
  it('검증 Tool은 이슈를 정상 결과로, 나머지는 isError로 알린다', async () => {
    expect(await tool('parse_and_validate_architecture', { spec: {} })).toMatchObject({ isError: false, structuredContent: { ok: false } });
    expect(await tool('simulate_architecture', { spec: {}, workload })).toMatchObject({ isError: true, structuredContent: { ok: false, issues: expect.arrayContaining([expect.objectContaining({ code: 'SCHEMA_ERROR' })]) } });
    expect(await tool('simulate_architecture', { spec, workload: { dau: 1 } })).toMatchObject({ isError: true });
    expect(await tool('get_preset_architecture', { id: 'nope' })).toMatchObject({ isError: true });
  });
  it('패치 회귀를 판정한다', async () => {
    const patch = (changes: object) => ({ title: 't', rationale: 'r', ops: [{ op: 'update_node', nodeId: 'order-db', changes }] });
    expect((await tool('verify_architecture_patch', { spec, workload, patch: patch({ replicas: 2 }) })).structuredContent.report.verdict).toBe('improved');
    expect((await tool('verify_architecture_patch', { spec, workload, patch: patch({ tier: 'small' }) })).structuredContent.report.verdict).toBe('regressed');
    expect((await tool('verify_architecture_patch', { spec, workload, patch: patch({}) })).isError).toBe(true);
    const missing = { title: 't', rationale: 'r', ops: [{ op: 'remove_node', nodeId: 'ghost' }] };
    expect(await tool('verify_architecture_patch', { spec, workload, patch: missing })).toMatchObject({ isError: true, structuredContent: { ok: false, issues: [{ code: 'PATCH_ERROR' }] } });
  });
});
