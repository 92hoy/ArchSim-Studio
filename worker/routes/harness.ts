import { HarnessApproveRequestSchema, HarnessStartRequestSchema } from '@shared/api/contracts';
import { type Context, Hono } from 'hono';
import { type HarnessDeps, HarnessError, QuotaExceededError, resolveApproval, startHarness } from '../../harness';
import { randomToken, sha256Hex } from '../crypto';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { GeminiError } from '../gemini';
import { createHarnessStore } from '../harness-store';
import { rateLimit, readBody, requireDb, requireSpec } from '../http';
import { generatePatch } from '../prompts';
import { retrieveEvidence } from '../rag';

/** 하네스는 Gemini를 모르므로 한도 초과만 하네스의 오류로 바꿔 던진다. */
async function withQuota<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    throw error instanceof GeminiError && error.kind === 'RATE_LIMITED' ? new QuotaExceededError(error.message) : error;
  }
}

function createDeps(c: Context<AppEnv>): HarnessDeps {
  const { env } = c;
  return {
    store: createHarnessStore(requireDb(c)),
    retrieve: (query) => withQuota(retrieveEvidence(env, query)),
    async proposePatch(request) {
      if (!env.GEMINI_API_KEY) throw new GeminiError('UNAVAILABLE', 'LLM이 설정되지 않았습니다');
      return withQuota(generatePatch(env.GEMINI_API_KEY, request));
    },
    randomToken,
    hashToken: sha256Hex,
    newId: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
  };
}

export const harnessRoutes = new Hono<AppEnv>()
  // 응답에 1회용 승인 토큰이 들어 있다.
  .use(async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
  })
  .post('/start', rateLimit, async (c) => {
    const { spec, workload, killed } = await readBody(c, HarnessStartRequestSchema);
    return c.json(await startHarness(createDeps(c), { spec: requireSpec(spec), workload, killed }), 201);
  })
  .post('/approve', rateLimit, async (c) => {
    const body = await readBody(c, HarnessApproveRequestSchema);
    try {
      return c.json(await resolveApproval(createDeps(c), body));
    } catch (error) {
      throw error instanceof HarnessError ? new ApiFailure(error.code, error.message) : error;
    }
  })
  .get('/:runId', async (c) => {
    const run = await createHarnessStore(requireDb(c)).load(c.req.param('runId'));
    if (!run) throw new ApiFailure('NOT_FOUND', '실행을 찾을 수 없습니다');
    return c.json(run);
  });
