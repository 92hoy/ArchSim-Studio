import type { RagSource } from '@shared/api/contracts';
import { selectEvidence } from '../harness/evidence';
import type { Env } from './env';
import { embedTexts, queryText } from './gemini';

const TOP_K = 5;

/** 바인딩이나 키가 없으면 빈 배열(근거 없음). 상류 오류는 던지며, 호출자가 실패로 닫는다. */
export async function retrieveEvidence(env: Env, query: string): Promise<RagSource[]> {
  if (!env.VECTORIZE || !env.GEMINI_API_KEY) return [];
  const [vector] = await embedTexts(env.GEMINI_API_KEY, [queryText(query)]);
  const { matches } = await env.VECTORIZE.query(vector!, { topK: TOP_K, returnMetadata: 'all' });
  const sources = matches.flatMap(({ id, score, metadata }): RagSource[] => {
    const { title, snippet } = metadata ?? {};
    return typeof title === 'string' && typeof snippet === 'string' ? [{ id, title, score, snippet }] : [];
  });
  return selectEvidence(sources);
}
