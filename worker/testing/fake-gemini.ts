/** 테스트 전용. scripts/ 테스트도 쓰므로 Workers 타입에 의존하지 않는다. */
import { EMBEDDING_DIMENSIONS } from '@shared/api/contracts';

/** Gemini 호출을 가로챈다. outputs는 생성 호출 순서대로 쓰이며 숫자는 HTTP 오류 상태다. */
export function fakeGemini(...outputs: (object | string | number)[]) {
  const requests: { url: string; headers: Headers; body: string }[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers as Record<string, string>), body: String(init?.body) });
    if (String(url).includes('batchEmbedContents')) {
      const { requests: items } = JSON.parse(String(init?.body)) as { requests: unknown[] };
      return Response.json({ embeddings: items.map(() => ({ values: Array(EMBEDDING_DIMENSIONS).fill(0.1) })) });
    }
    const output = outputs.shift() ?? 500;
    if (typeof output === 'number') return new Response('upstream secret detail', { status: output });
    const text = typeof output === 'string' ? output : JSON.stringify(output);
    return Response.json({ status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text }] }] });
  };
  return { fetch, requests, generations: () => requests.filter((r) => r.url.endsWith('/interactions')) };
}
