import { GenerateRequestSchema, type GenerateResponse } from '@shared/api/contracts';
import { parseArchitecture, withSelfCorrection } from '@shared/dsl';
import { Hono } from 'hono';
import { GenerationCache } from '../cache';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { GeminiError } from '../gemini';
import { rateLimit, readBody } from '../http';
import { generateSpec } from '../prompts';
import { retrieveEvidence } from '../rag';

export const generateRoutes = new Hono<AppEnv>().post('/', rateLimit, async (c) => {
  const { prompt } = await readBody(c, GenerateRequestSchema);
  const cache = await GenerationCache.forPrompt(prompt, new URL(c.req.url).origin, c.env.ARCHSIM_CACHE);
  const hit = await cache.read();
  if (hit) return c.json(hit);

  const apiKey = c.env.GEMINI_API_KEY;
  if (!apiKey) throw new ApiFailure('LLM_UNAVAILABLE', 'LLM이 설정되지 않았습니다. 프리셋은 계속 사용할 수 있습니다');

  try {
    const sources = await retrieveEvidence(c.env, prompt).catch((error: unknown) => {
      if (error instanceof GeminiError) throw error;
      // 근거가 없는 것(422)과 검색 서비스 장애(503)를 구분한다.
      console.warn(JSON.stringify({ event: 'rag_error', name: error instanceof Error ? error.name : 'unknown' }));
      throw new ApiFailure('LLM_UNAVAILABLE', '근거 검색 서비스를 사용할 수 없습니다');
    });
    if (!sources.length) throw new ApiFailure('INSUFFICIENT_EVIDENCE', '신뢰할 수 있는 근거 패턴을 찾지 못해 생성하지 않았습니다');

    const result = await withSelfCorrection(
      (issues) => generateSpec(apiKey, prompt, sources, issues),
      (raw) => {
        const parsed = parseArchitecture(raw);
        return parsed.ok ? { ok: true, value: parsed.spec } : parsed;
      },
    );
    if (!result.ok) throw new ApiFailure('VALIDATION_FAILED', '생성 결과가 검증을 통과하지 못했습니다', result.issues);

    const generated = { spec: result.value, corrections: result.corrections, sources };
    await cache.write(generated);
    return c.json({ ...generated, cache: 'MISS' } satisfies GenerateResponse);
  } catch (error) {
    if (!(error instanceof GeminiError)) throw error;
    if (error.kind === 'UNAVAILABLE') throw new ApiFailure('LLM_UNAVAILABLE', error.message);
    // 처리하는 사이 같은 프롬프트의 다른 요청이 캐시를 채웠을 수 있다.
    const late = await cache.read();
    if (late) return c.json(late);
    throw new ApiFailure('RATE_LIMITED', error.message);
  }
});
