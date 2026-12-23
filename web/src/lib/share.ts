import { type ArchSpec, parseArchitecture, type Workload, WorkloadSchema } from '@shared/dsl';

export interface SharedState {
  spec: ArchSpec;
  workload: Workload;
  killed: string[];
}
export type ParseSharedResult = { ok: true; state: SharedState } | { ok: false; message: string };

const HASH_KEY = '#s=';
const MAX_JSON_CHARS = 200_000;

const toBase64Url = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const pipe = (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));

export const serializeState = (state: SharedState) => JSON.stringify({ spec: state.spec, workload: state.workload, killed: state.killed }, null, 2);

/** 링크나 파일에서 온 값은 신뢰하지 않는다. 앱과 같은 스키마·불변식을 통과해야 한다. */
export function parseState(json: string): ParseSharedResult {
  if (json.length > MAX_JSON_CHARS) return { ok: false, message: '파일이 너무 큽니다.' };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, message: 'JSON 형식이 아닙니다.' };
  }
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const spec = parseArchitecture(body.spec ?? raw);
  if (!spec.ok) return { ok: false, message: spec.issues[0]?.message ?? '설계도 형식이 맞지 않습니다.' };
  const workload = WorkloadSchema.safeParse(body.workload ?? { dau: 100_000 });
  if (!workload.success) return { ok: false, message: '트래픽 설정이 올바르지 않습니다.' };
  const ids = new Set(spec.spec.nodes.map((n) => n.id));
  const killed = Array.isArray(body.killed) ? body.killed.filter((id): id is string => typeof id === 'string' && ids.has(id)) : [];
  return { ok: true, state: { spec: spec.spec, workload: workload.data, killed } };
}

/** 설계도 전체를 URL 해시에 담는다. 해시는 서버로 전송되지 않는다. */
export async function buildShareUrl(state: SharedState, base: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  const packed = new Uint8Array(await pipe(bytes, new CompressionStream('deflate-raw')).arrayBuffer());
  return `${base.split('#')[0]}${HASH_KEY}${toBase64Url(packed)}`;
}

export async function readShareHash(hash: string): Promise<ParseSharedResult | null> {
  if (!hash.startsWith(HASH_KEY)) return null;
  try {
    const reader = pipe(fromBase64Url(hash.slice(HASH_KEY.length)), new DecompressionStream('deflate-raw')).body!.getReader();
    const decoder = new TextDecoder();
    let json = '';
    // 작은 링크가 거대한 데이터로 풀리는 경우를 막는다.
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      json += decoder.decode(r.value, { stream: true });
      if (json.length > MAX_JSON_CHARS) {
        await reader.cancel();
        break;
      }
    }
    return parseState(json);
  } catch {
    return { ok: false, message: '링크가 잘렸거나 손상되었습니다.' };
  }
}
