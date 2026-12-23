import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { handleMcp, rejectLargeBody } from '../mcp/server';
import type { AppEnv } from './env';
import { ApiFailure, ERROR_STATUS, errorBody } from './errors';
import { guardWrites, withinRateLimit } from './http';
import { evalRoutes } from './routes/eval';
import { generateRoutes } from './routes/generate';
import { harnessRoutes } from './routes/harness';
import { snapshotRoutes } from './routes/snapshots';

const MAX_BODY_BYTES = 64 * 1024;

const app = new Hono<AppEnv>();

app.use(secureHeaders());
app.use('/api/*', guardWrites);
// 계약의 INVALID_REQUEST는 400이므로 413 대신 400으로 통일한다.
app.use('/api/*', bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(errorBody('INVALID_REQUEST', '요청 본문은 64KB 이하여야 합니다'), 400) }));

app.get('/api/health', (c) => {
  const { DB, ARCHSIM_CACHE, VECTORIZE, RATE_LIMITER, ASSETS, GEMINI_API_KEY } = c.env;
  return c.json({
    ok: true,
    bindings: { DB: !!DB, ARCHSIM_CACHE: !!ARCHSIM_CACHE, VECTORIZE: !!VECTORIZE, RATE_LIMITER: !!RATE_LIMITER, ASSETS: !!ASSETS },
    geminiConfigured: !!GEMINI_API_KEY,
  });
});
app.route('/api/generate', generateRoutes);
app.route('/api/harness', harnessRoutes);
app.route('/api/snapshots', snapshotRoutes);
app.route('/api/eval', evalRoutes);

app.all('/mcp', bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => rejectLargeBody(c.req.raw) }), (c) => handleMcp(c.req.raw, { allowToolCall: () => withinRateLimit(c, 'mcp') }));

app.notFound((c) => c.json(errorBody('NOT_FOUND', '존재하지 않는 경로입니다'), 404));
app.onError((error, c) => {
  if (error instanceof ApiFailure) {
    if (error.code === 'RATE_LIMITED') c.header('retry-after', '60');
    return c.json(errorBody(error.code, error.message, error.issues), ERROR_STATUS[error.code]);
  }
  // 요청 본문과 토큰은 기록하지 않는다.
  console.error(JSON.stringify({ event: 'unhandled_error', method: c.req.method, path: c.req.path, name: error.name, message: error.message }));
  return c.json(errorBody('INTERNAL', '서버 오류가 발생했습니다'), 500);
});

export default app;
