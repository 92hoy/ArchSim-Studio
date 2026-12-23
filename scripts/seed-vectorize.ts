/** 아키텍처 패턴을 임베딩해 Vectorize에 upsert한다. 실행: npm run seed:vectorize */
import { RAG_MIN_SIMILARITY } from '../shared/api/contracts';
import { documentText, embedTexts, queryText } from '../worker/gemini';
import { PATTERNS } from './patterns';

export const INDEX_NAME = 'archsim-patterns';
const REQUIRED_ENV = ['GEMINI_API_KEY', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] as const;
/** 0.65 임계값이 임베딩 모델과 맞는지 확인하는 표본 질의 */
const SAMPLE_QUERIES = ['단일 장애점 제거와 이중화', '캐시 스탬피드 방어와 데이터베이스 보호', '메시지 큐 백로그 해소와 컨슈머 확장', '50만 사용자가 쓰는 쇼핑몰을 설계해줘'];

const cosine = (a: number[], b: number[]) => {
  const dot = (x: number[], y: number[]) => x.reduce((sum, v, i) => sum + v * y[i]!, 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
};

export async function seed(env: Record<string, string | undefined>, log: (line: string) => void): Promise<number> {
  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  if (missing.length) {
    log(`필수 환경 변수가 없습니다: ${missing.join(', ')}`);
    return 1;
  }
  const texts = [...PATTERNS.map((p) => documentText(p.title, p.snippet)), ...SAMPLE_QUERIES.map(queryText)];
  const vectors = await embedTexts(env.GEMINI_API_KEY!, texts);
  const documents = PATTERNS.map(({ id, title, snippet }, i) => ({ id, values: vectors[i]!, metadata: { title, snippet } }));

  const form = new FormData();
  form.append('vectors', new Blob([documents.map((d) => JSON.stringify(d)).join('\n')], { type: 'application/x-ndjson' }), 'vectors.ndjson');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/vectorize/v2/indexes/${INDEX_NAME}/upsert`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => null)) as { success?: boolean; errors?: { code?: number; message?: string }[] } | null;
  if (!res.ok || !body?.success) {
    log(`Vectorize upsert 실패(HTTP ${res.status}): ${(body?.errors ?? []).map((e) => `${e.code} ${e.message}`).join('; ') || '상세 없음'}`);
    return 1;
  }
  log(`${documents.length}건을 ${INDEX_NAME}에 upsert했습니다. 검색 반영까지 수 초가 걸립니다.`);

  SAMPLE_QUERIES.forEach((query, i) => {
    const vector = vectors[PATTERNS.length + i]!;
    const best = documents.map((d) => ({ id: d.id, score: cosine(vector, d.values) })).sort((a, b) => b.score - a.score)[0]!;
    log(`${best.score >= RAG_MIN_SIMILARITY ? '통과' : '미달'} ${best.score.toFixed(3)} ${best.id} <- ${query}`);
  });
  return 0;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/seed-vectorize.ts')) {
  try {
    process.exitCode = await seed(process.env, console.log);
  } catch (error) {
    console.error(`시드 실패: ${error instanceof Error ? error.message : '알 수 없는 오류'}`);
    process.exitCode = 1;
  }
}
