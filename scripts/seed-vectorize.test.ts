import { afterEach, expect, it, vi } from 'vitest';
import { fakeGemini } from '../worker/testing/fake-gemini';
import { PATTERNS } from './patterns';
import { seed } from './seed-vectorize';

afterEach(() => vi.unstubAllGlobals());
const env = { GEMINI_API_KEY: 'g-secret', CLOUDFLARE_API_TOKEN: 'c-secret', CLOUDFLARE_ACCOUNT_ID: 'acc' };

it('패턴은 20건 이상이고 id가 유일하며 Vectorize id 한도(64바이트) 안이다', () => {
  expect(PATTERNS.length).toBeGreaterThanOrEqual(20);
  expect(new Set(PATTERNS.map((p) => p.id)).size).toBe(PATTERNS.length);
  expect(PATTERNS.every((p) => p.id.length <= 64)).toBe(true);
});
it('환경 변수가 없으면 이름을 알리고 1로 끝난다', async () => {
  const log = vi.fn();
  expect(await seed({ GEMINI_API_KEY: 'x' }, log)).toBe(1);
  expect(log.mock.calls[0]![0]).toContain('CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID');
});
it('NDJSON으로 upsert하고 실패를 보고하며 비밀값을 출력하지 않는다', async () => {
  const gemini = fakeGemini();
  let uploaded = '';
  let ok = true;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.startsWith('https://api.cloudflare.com/')) return gemini.fetch(url, init);
    expect(url).toBe('https://api.cloudflare.com/client/v4/accounts/acc/vectorize/v2/indexes/archsim-patterns/upsert');
    uploaded = await ((init.body as FormData).get('vectors') as Blob).text();
    return Response.json({ success: ok, errors: [{ code: 1, message: 'no' }] }, { status: ok ? 200 : 403 });
  });
  const log = vi.fn();
  expect(await seed(env, log)).toBe(0);
  const lines = uploaded.split('\n').map((l) => JSON.parse(l) as { values: number[]; metadata: object });
  expect(lines).toHaveLength(PATTERNS.length);
  expect(lines[0]).toMatchObject({ id: PATTERNS[0]!.id, metadata: { title: PATTERNS[0]!.title, snippet: PATTERNS[0]!.snippet } });
  expect(lines[0]!.values).toHaveLength(768);
  ok = false;
  expect(await seed(env, log)).toBe(1);
  expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
});
