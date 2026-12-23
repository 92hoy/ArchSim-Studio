import { type GenerateResponse, GenerateResponseSchema } from '@shared/api/contracts';
import { checkInvariants } from '@shared/dsl';
import { selectEvidence } from '../harness/evidence';
import { sha256Hex } from './crypto';
import { GEMINI } from './gemini';

const TTL_SECONDS = 7 * 24 * 60 * 60;
/** 프롬프트나 검증 규칙이 바뀌어 기존 결과를 버려야 할 때 올린다. */
const CACHE_VERSION = 'v1';

export type CachedGeneration = Omit<GenerateResponse, 'cache'>;
/** 저장 이후 규칙이 바뀌었거나 값이 오염됐을 수 있으므로 읽을 때도 근거와 불변식을 다시 확인한다. */
const CachedSchema = GenerateResponseSchema.omit({ cache: true }).refine(
  ({ spec, sources }) => sources.length > 0 && selectEvidence(sources).length === sources.length && checkInvariants(spec).length === 0,
);

export const normalizePrompt = (prompt: string) => prompt.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** L1(Cache API) → L2(KV). 캐시 장애는 요청을 실패시키지 않고 MISS로 처리한다. */
export class GenerationCache {
  private constructor(
    private readonly key: string,
    private readonly l1Url: string,
    private readonly kv: KVNamespace | undefined,
  ) {}

  static async forPrompt(prompt: string, origin: string, kv: KVNamespace | undefined): Promise<GenerationCache> {
    const hash = await sha256Hex(`${CACHE_VERSION}\n${GEMINI.generationModel}\n${normalizePrompt(prompt)}`);
    return new GenerationCache(`generate:${hash}`, `${origin}/__cache/generate/${hash}`, kv);
  }

  async read(): Promise<GenerateResponse | null> {
    const l1 = await quietly(async () => (await edgeCache()?.match(this.l1Url))?.json());
    const fromL1 = CachedSchema.safeParse(l1);
    if (fromL1.success) return { ...fromL1.data, cache: 'L1' };
    const l2 = await quietly(async () => this.kv?.get(this.key, 'json'));
    const fromL2 = CachedSchema.safeParse(l2);
    if (!fromL2.success) return null;
    await this.writeL1(fromL2.data);
    return { ...fromL2.data, cache: 'L2' };
  }

  /** MISS에서 검증을 통과한 결과에만 호출한다(KV 무료 쓰기 한도 1,000회/일). */
  async write(value: CachedGeneration): Promise<void> {
    await Promise.all([this.writeL1(value), quietly(async () => this.kv?.put(this.key, JSON.stringify(value), { expirationTtl: TTL_SECONDS }))]);
  }

  private writeL1(value: CachedGeneration) {
    return quietly(async () => edgeCache()?.put(this.l1Url, Response.json(value, { headers: { 'cache-control': `public, max-age=${TTL_SECONDS}` } })));
  }
}

const edgeCache = (): Cache | undefined => (typeof caches === 'undefined' ? undefined : caches.default);

async function quietly<T>(run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch (error) {
    console.warn(JSON.stringify({ event: 'cache_error', name: error instanceof Error ? error.name : 'unknown' }));
    return undefined;
  }
}
