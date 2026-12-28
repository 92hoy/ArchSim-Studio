import { ApiErrorSchema, type EvalReport, EvalResponseSchema, GenerateResponseSchema, HarnessActionResponseSchema, HarnessRunSchema, SnapshotListResponseSchema, SnapshotSchema } from '@shared/api/contracts';
import { ArchPatchSchema, ArchSpecSchema, PRESETS } from '@shared/dsl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import app from './index';
import { toModelSchema } from './model-schema';
import { BAD_PATCH, fakeCaches, fakeD1, fakeKv, fakeVectorize, GOOD_PATCH } from './testing/fakes';
import { GEMINI } from './gemini';
import { fakeGemini } from './testing/fake-gemini';

const { spec, workload } = PRESETS['commerce-500k'];
const KEY = 'gemini-test-key';
const call = (env: Env, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(
    path,
    body === undefined ? { headers } : { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } },
    env,
  );
const expectError = async (res: Response, status: number, code: string) => {
  expect(res.status).toBe(status);
  const body = ApiErrorSchema.parse(await res.json());
  expect(body.error.code).toBe(code);
  return body.error;
};
const logs: string[] = [];

beforeEach(() => {
  logs.length = 0;
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.join(' ')));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('공통', () => {
  it('health는 바인딩 존재 여부만 알린다', async () => {
    const res = await call({ DB: fakeD1().db, GEMINI_API_KEY: KEY }, '/api/health');
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ ok: true, bindings: { DB: true, VECTORIZE: false }, geminiConfigured: true });
    expect(text).not.toContain(KEY);
    expect(await (await call({}, '/api/health')).json()).toMatchObject({ geminiConfigured: false });
  });
  it('오류는 모두 ApiErrorSchema 형식이다', async () => {
    await expectError(await call({}, '/api/nope'), 404, 'NOT_FOUND');
    await expectError(await call({}, '/api/generate', '{'), 400, 'INVALID_REQUEST');
    expect((await expectError(await call({}, '/api/generate', { prompt: 'a', extra: 1 }), 400, 'INVALID_REQUEST')).issues!.length).toBeGreaterThan(0);
    await expectError(await call({}, '/api/generate', { prompt: 'x'.repeat(65 * 1024) }), 400, 'INVALID_REQUEST');
    const internal = await expectError(await call({}, '/api/snapshots'), 500, 'INTERNAL');
    expect(internal.message).not.toContain('undefined');
  });
  it.each(['/api/generate', '/api/harness/start', '/api/harness/approve', '/api/snapshots', '/api/eval'])('%s POST는 한도 초과 시 429', async (path) => {
    const limit = vi.fn(async () => ({ success: false }));
    const res = await call({ RATE_LIMITER: { limit } as unknown as RateLimit }, path, {}, { 'cf-connecting-ip': '1.2.3.4' });
    expect(res.headers.get('retry-after')).toBe('60');
    await expectError(res, 429, 'RATE_LIMITED');
    expect(limit).toHaveBeenCalledWith({ key: 'api:1.2.3.4' });
  });
  it('쓰기 요청은 JSON과 같은 출처(또는 localhost)만 받는다', async () => {
    const env: Env = { DB: fakeD1().db };
    const post = (headers: Record<string, string>) => call(env, '/api/snapshots', { name: 'x', spec, workload }, headers);
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'text/plain; application/json']) await expectError(await post({ 'content-type': type }), 400, 'INVALID_REQUEST');
    const noType = await app.request('/api/snapshots', { method: 'POST', body: new Uint8Array([123, 125]) }, env);
    await expectError(noType, 400, 'INVALID_REQUEST');
    for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example']) await expectError(await post({ origin }), 400, 'INVALID_REQUEST');
    expect(await (await call(env, '/api/snapshots')).json()).toEqual({ snapshots: [] });
    for (const headers of [{}, { origin: 'http://localhost:5173' }, { origin: 'http://127.0.0.1:8787' }, { 'content-type': 'Application/JSON; charset=utf-8' }] as Record<string, string>[]) {
      expect((await post(headers)).status).toBe(201);
    }
    const sameOrigin = (origin: string) =>
      app.request('https://preview.example/api/snapshots', { method: 'POST', body: JSON.stringify({ name: 'x', spec, workload }), headers: { 'content-type': 'application/json', origin } }, env);
    expect((await sameOrigin('https://preview.example')).status).toBe(201);
    expect((await sameOrigin('http://preview.example')).status).toBe(400);
  });
  it('정상·오류 응답 모두 보안 헤더를 갖는다', async () => {
    for (const path of ['/api/health', '/api/nope', '/mcp']) expect((await call({}, path)).headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('POST /api/generate', () => {
  const setup = (...outputs: (object | string | number)[]) => {
    const gemini = fakeGemini(...outputs);
    const edge = fakeCaches();
    const kv = fakeKv();
    vi.stubGlobal('fetch', gemini.fetch);
    vi.stubGlobal('caches', edge.caches);
    const env: Env = { GEMINI_API_KEY: KEY, VECTORIZE: fakeVectorize(0.9), ARCHSIM_CACHE: kv.kv };
    return { gemini, edge, kv, env };
  };
  const prompt = '쇼핑몰을  설계해줘 ABC';

  it('MISS -> L1 -> L2 순서로 응답하고 KV에는 한 번만 쓴다', async () => {
    const { gemini, edge, kv, env } = setup(spec);
    const miss = GenerateResponseSchema.parse(await (await call(env, '/api/generate', { prompt })).json());
    expect(miss).toMatchObject({ cache: 'MISS', corrections: 0, sources: [{ score: 0.9 }] });
    expect(await (await call(env, '/api/generate', { prompt: '쇼핑몰을 설계해줘 abc ' })).json()).toEqual({ ...miss, cache: 'L1' });
    edge.data.clear();
    expect(await (await call(env, '/api/generate', { prompt })).json()).toMatchObject({ cache: 'L2' });
    expect(await (await call(env, '/api/generate', { prompt })).json()).toMatchObject({ cache: 'L1' });
    expect(kv.calls.puts).toBe(1);
    expect(gemini.generations()).toHaveLength(1);
  });
  it('키는 헤더로만 보내고 프롬프트는 데이터로 분리한다', async () => {
    const { gemini, env } = setup(spec);
    await call(env, '/api/generate', { prompt });
    for (const r of gemini.requests) {
      expect(r.url).not.toContain(KEY);
      expect(r.headers.get('x-goog-api-key')).toBe(KEY);
      expect(r.body).not.toContain(KEY);
    }
    const body = JSON.parse(gemini.generations()[0]!.body) as { system_instruction: string; input: string; store: boolean };
    expect(body.system_instruction).not.toContain('쇼핑몰');
    expect(JSON.parse(body.input)).toMatchObject({ requirements: prompt });
    expect(body.store).toBe(false);
  });
  it('깨진 JSON을 교정하고, 교정 실패는 저장하지 않는다', async () => {
    const ok = setup('not json', spec);
    expect(await (await call(ok.env, '/api/generate', { prompt })).json()).toMatchObject({ corrections: 1 });
    const bad = setup({}, {}, {}, spec);
    expect((await expectError(await call(bad.env, '/api/generate', { prompt }), 422, 'VALIDATION_FAILED')).issues!.length).toBeGreaterThan(0);
    expect(bad.gemini.generations()).toHaveLength(3);
    expect(bad.kv.calls.puts).toBe(0);
  });
  it('429는 캐시가 있으면 캐시, 없으면 RATE_LIMITED', async () => {
    const { env, kv, gemini } = setup(429, 429);
    await expectError(await call(env, '/api/generate', { prompt }), 429, 'RATE_LIMITED');
    expect(kv.calls.puts).toBe(0);
    // 429를 받는 사이 다른 요청이 KV를 채운 경우
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('/interactions')) return gemini.fetch(url, init);
      kv.kv.get = (async () => ({ spec, corrections: 0, sources: [{ id: 'p', title: 't', score: 0.9, snippet: 's' }] })) as unknown as KVNamespace['get'];
      return new Response(null, { status: 429 });
    });
    expect(await (await call(env, '/api/generate', { prompt })).json()).toMatchObject({ cache: 'L2' });
  });
  it.each([
    ['시간 초과', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['과부하 503', async () => new Response(null, { status: 503 })],
    ['한도 초과 429', async () => new Response(null, { status: 429 })],
  ])('기본 모델이 %s면 예비 모델로 한 번 더 만든다', async (_name, fail) => {
    const { gemini, env } = setup(spec);
    const models: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('/interactions')) return gemini.fetch(url, init);
      const { model } = JSON.parse(String(init.body)) as { model: string };
      models.push(model);
      return model === GEMINI.generationModel ? fail() : gemini.fetch(url, init);
    });
    expect((await call(env, '/api/generate', { prompt })).status).toBe(200);
    expect(models).toEqual([GEMINI.generationModel, GEMINI.fallbackModel]);
  });
  it('예비 모델의 일시적 5xx는 재시도한다', async () => {
    const { gemini, env } = setup(503, 503, spec);
    expect((await call(env, '/api/generate', { prompt })).status).toBe(200);
    expect(gemini.generations()).toHaveLength(3);
  });
  it('키가 없거나 상류 오류면 503이며 상류 본문을 노출하지 않는다', async () => {
    const { env } = setup(500);
    await expectError(await call({ ...env, GEMINI_API_KEY: undefined }, '/api/generate', { prompt }), 503, 'LLM_UNAVAILABLE');
    const error = await expectError(await call(env, '/api/generate', { prompt }), 503, 'LLM_UNAVAILABLE');
    expect(error.message + logs.join()).not.toContain('secret');
  });
  it('근거가 없으면 생성하지 않는다', async () => {
    const { env, gemini } = setup(spec);
    for (const VECTORIZE of [undefined, fakeVectorize(), fakeVectorize(0.6499)]) {
      await expectError(await call({ ...env, VECTORIZE }, '/api/generate', { prompt }), 422, 'INSUFFICIENT_EVIDENCE');
    }
    expect(gemini.generations()).toHaveLength(0);
    expect((await call({ ...env, VECTORIZE: fakeVectorize(0.65, 0.2) }, '/api/generate', { prompt })).status).toBe(200);
  });
  it('근거 검색 장애는 근거 부족(422)이 아니라 503이다', async () => {
    const { env, gemini } = setup(spec);
    const broken = { query: async () => Promise.reject(new Error('down')) } as unknown as Vectorize;
    await expectError(await call({ ...env, VECTORIZE: broken }, '/api/generate', { prompt }), 503, 'LLM_UNAVAILABLE');
    for (const [status, code] of [[500, 'LLM_UNAVAILABLE'], [429, 'RATE_LIMITED']] as const) {
      vi.stubGlobal('fetch', async () => new Response(null, { status }));
      await expectError(await call(env, '/api/generate', { prompt }), status === 429 ? 429 : 503, code);
    }
    expect(gemini.generations()).toHaveLength(0);
  });
  it('근거나 불변식을 어긴 캐시는 MISS로 처리한다', async () => {
    const source = (score: number) => ({ id: 'p', title: 't', score, snippet: 's' });
    const isolated = { ...spec, nodes: [...spec.nodes, { id: 'lonely', type: 'db', label: 'x', tier: 'small', replicas: 1 }] };
    for (const poisoned of [{ spec, sources: [] }, { spec, sources: [source(0.9), source(0.64)] }, { spec: isolated, sources: [source(0.9)] }]) {
      const { env, kv, edge } = setup(spec);
      await call(env, '/api/generate', { prompt });
      const value = JSON.stringify({ corrections: 0, ...poisoned });
      for (const key of kv.data.keys()) kv.data.set(key, value);
      for (const key of edge.data.keys()) edge.data.set(key, new Response(value));
      vi.stubGlobal('fetch', fakeGemini(spec).fetch);
      expect(await (await call(env, '/api/generate', { prompt })).json()).toMatchObject({ cache: 'MISS', spec });
    }
  });
});

describe('/api/harness (D1)', () => {
  const setup = (...outputs: (object | number)[]) => {
    vi.stubGlobal('fetch', fakeGemini(...outputs).fetch);
    const { db, sqlite } = fakeD1();
    const env: Env = { DB: db, GEMINI_API_KEY: KEY, VECTORIZE: fakeVectorize(0.9) };
    const start = async () => {
      const res = await call(env, '/api/harness/start', { spec, workload });
      expect(res.status).toBe(201);
      expect(res.headers.get('cache-control')).toBe('no-store');
      return HarnessActionResponseSchema.parse(await res.json());
    };
    const decide = (runId: string, approvalToken: string | null, decision = 'approve') => call(env, '/api/harness/approve', { runId, approvalToken, decision });
    return { env, sqlite, start, decide };
  };

  it('토큰은 해시로만 저장되고 GET과 로그에 나오지 않는다', async () => {
    const { env, sqlite, start } = setup(GOOD_PATCH);
    const { run, approvalToken } = await start();
    const secret = approvalToken!;
    expect(secret).toMatch(/^[\w-]{43}$/);
    const got = await (await call(env, `/api/harness/${run.id}`)).text();
    expect(HarnessRunSchema.parse(JSON.parse(got))).toEqual(run);
    const row = sqlite.prepare('SELECT * FROM harness_runs').get() as { approval_token_hash: string };
    expect(row.approval_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(got).not.toContain(row.approval_token_hash);
    const dump = JSON.stringify([row, sqlite.prepare('SELECT * FROM harness_step_logs').all()]) + got + logs.join();
    expect(dump).not.toContain(secret);
  });
  it('동시 승인 2건 중 1건만 성공하고 재사용은 409', async () => {
    const { sqlite, start, decide } = setup(GOOD_PATCH);
    const { run, approvalToken } = await start();
    const statuses = (await Promise.all([decide(run.id, approvalToken), decide(run.id, approvalToken)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 409]);
    await expectError(await decide(run.id, approvalToken), 409, 'CONFLICT');
    const steps = sqlite.prepare('SELECT state FROM harness_step_logs ORDER BY id').all().map((s) => s.state);
    expect(steps).toEqual(['DIAGNOSING', 'ANALYZING_RAG', 'PROPOSING_PATCH', 'AWAITING_APPROVAL', 'APPLYING_AND_RESIMULATING', 'VERIFIED']);
  });
  it('회귀 롤백 후 새 토큰만 유효하다', async () => {
    const { env, start, decide } = setup(BAD_PATCH, GOOD_PATCH);
    const first = await start();
    const response = await decide(first.run.id, first.approvalToken);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const second = HarnessActionResponseSchema.parse(await response.json());
    expect(second.run).toMatchObject({ state: 'AWAITING_APPROVAL', attempt: 1, spec });
    await expectError(await decide(first.run.id, first.approvalToken), 409, 'CONFLICT');
    await expectError(await decide(first.run.id, '0.fake'), 401, 'UNAUTHORIZED');
    expect(await (await call(env, `/api/harness/${first.run.id}`)).text()).not.toContain('consumed');
    expect(await (await decide(first.run.id, second.approvalToken)).json()).toMatchObject({ run: { state: 'VERIFIED' }, approvalToken: null });
  });
  it.each(['approve', 'reject'])('%s 소비 중 D1이 실패하면 토큰, 상태, 로그가 모두 그대로다', async (decision) => {
    const { env, sqlite, start, decide } = setup(GOOD_PATCH);
    const { run, approvalToken } = await start();
    const dump = () => JSON.stringify([sqlite.prepare('SELECT * FROM harness_runs').all(), sqlite.prepare('SELECT * FROM harness_step_logs').all()]);
    const before = dump();
    sqlite.exec("CREATE TRIGGER fail BEFORE UPDATE ON harness_runs BEGIN SELECT RAISE(ABORT, 'down'); END");
    await expectError(await decide(run.id, approvalToken, decision), 500, 'INTERNAL');
    expect(dump()).toBe(before);
    sqlite.exec('DROP TRIGGER fail');
    expect((await decide(run.id, approvalToken, decision)).status).toBe(200);
    const got = HarnessRunSchema.parse(await (await call(env, `/api/harness/${run.id}`)).json());
    expect(got.state).toBe(got.steps.at(-1)!.state);
  });
  it('거절은 상태, 사유, 로그를 한 번에 남긴다', async () => {
    const { env, start, decide } = setup(GOOD_PATCH);
    const { run, approvalToken } = await start();
    const statuses = await Promise.all([1, 2, 3].map(async () => (await decide(run.id, approvalToken, 'reject')).status));
    expect(statuses.sort()).toEqual([200, 409, 409]);
    const got = HarnessRunSchema.parse(await (await call(env, `/api/harness/${run.id}`)).json());
    expect(got.failureReason).toContain('거절');
    expect(got.steps.filter((s) => s.state === 'FAILED_SAFE')).toHaveLength(1);
  });
  it('401, 404, 422, 거절', async () => {
    const { env, start, decide } = setup(GOOD_PATCH);
    const { run, approvalToken } = await start();
    await expectError(await decide(run.id, 'wrong'), 401, 'UNAUTHORIZED');
    await expectError(await decide('missing', 'wrong'), 404, 'NOT_FOUND');
    await expectError(await call(env, '/api/harness/missing'), 404, 'NOT_FOUND');
    await expectError(await call(env, '/api/harness/start', { spec: {}, workload }), 422, 'VALIDATION_FAILED');
    expect(await (await decide(run.id, approvalToken, 'reject')).json()).toMatchObject({ run: { state: 'FAILED_SAFE', resultSpec: null } });
  });
  it.each([
    ['키 없음', { GEMINI_API_KEY: undefined }],
    ['바인딩 없음', { VECTORIZE: undefined }],
    ['유사도 미달', { VECTORIZE: fakeVectorize(0.64) }],
  ])('%s이면 FAILED_SAFE', async (_name, override) => {
    const { env } = setup(GOOD_PATCH);
    expect(await (await call({ ...env, ...override }, '/api/harness/start', { spec, workload })).json()).toMatchObject({ run: { state: 'FAILED_SAFE', patch: null }, approvalToken: null });
  });
  it('Gemini 429면 한도 초과를 이유로 남긴다', async () => {
    const { run } = await setup(429, 429).start();
    expect(run).toMatchObject({ state: 'FAILED_SAFE', failureReason: expect.stringContaining('무료 사용 한도') });
  });
});

describe('/api/snapshots', () => {
  it('저장, 목록, 조회', async () => {
    const env: Env = { DB: fakeD1().db };
    const res = await call(env, '/api/snapshots', { name: ' 초안 ', spec, workload });
    expect(res.status).toBe(201);
    const saved = SnapshotSchema.parse(await res.json());
    expect(saved).toMatchObject({ name: '초안', spec });
    expect(SnapshotListResponseSchema.parse(await (await call(env, '/api/snapshots')).json()).snapshots).toEqual([{ id: saved.id, name: '초안', createdAt: saved.createdAt }]);
    expect(await (await call(env, `/api/snapshots/${saved.id}`)).json()).toEqual(saved);
    await expectError(await call(env, '/api/snapshots/none'), 404, 'NOT_FOUND');
    await expectError(await call(env, '/api/snapshots', { name: 'x', spec: {}, workload }), 422, 'VALIDATION_FAILED');
  });
});

describe('/api/eval', () => {
  const report: EvalReport = {
    id: 'e1',
    createdAt: '2026-01-02T09:00:00+09:00',
    mode: 'offline-mock',
    total: 28,
    metrics: { schemaValidity: 1, diagnosisAccuracy: 1, hallucinationRate: 0, guardrailPassRate: 1 },
    judgeScore: null,
    passed: true,
    failures: [],
  };
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });
  it('토큰이 없거나 틀리거나 미설정이면 401', async () => {
    const env: Env = { DB: fakeD1().db, EVAL_INGEST_TOKEN: 'secret' };
    await expectError(await call(env, '/api/eval', report), 401, 'UNAUTHORIZED');
    await expectError(await call(env, '/api/eval', report, auth('secreT')), 401, 'UNAUTHORIZED');
    await expectError(await call({ DB: env.DB }, '/api/eval', report, auth('undefined')), 401, 'UNAUTHORIZED');
  });
  it('저장하고 최신순으로 돌려준다', async () => {
    const env: Env = { DB: fakeD1().db, EVAL_INGEST_TOKEN: 'secret' };
    expect(await (await call(env, '/api/eval')).json()).toEqual({ latest: null, history: [] });
    // UTC로는 e1이 e0보다 이르다.
    for (const r of [report, { ...report, id: 'e0', createdAt: '2026-01-02T01:00:00Z' }, report]) expect((await call(env, '/api/eval', r, auth('secret'))).status).toBe(201);
    const body = EvalResponseSchema.parse(await (await call(env, '/api/eval')).json());
    expect(body.history.map((r) => r.id)).toEqual(['e0', 'e1']);
    expect(body.latest!.id).toBe('e0');
    await expectError(await call(env, '/api/eval', { ...report, createdAt: 'soon' }, auth('secret')), 400, 'INVALID_REQUEST');
  });
});

it('모델용 스키마는 union 없이 축약되고 서버 기본값 필드를 요구하지 않는다', () => {
  const text = JSON.stringify([toModelSchema(ArchSpecSchema), toModelSchema(ArchPatchSchema)]);
  for (const banned of ['oneOf', 'anyOf', 'drilldownUrl', 'pattern', '$schema']) expect(text).not.toContain(`"${banned}"`);
  expect(toModelSchema(ArchSpecSchema)).toMatchObject({
    properties: { nodes: { items: { properties: { type: { enum: expect.arrayContaining(['client', 'mq', 'storage']) }, meta: { type: 'object' } }, required: ['id', 'label', 'tier', 'replicas', 'type'] } } },
  });
  expect(toModelSchema(ArchPatchSchema)).toMatchObject({ properties: { ops: { items: { required: ['op'], properties: { op: { enum: ['add_node', 'remove_node', 'update_node', 'add_edge', 'remove_edge'] } } } } } });
});
