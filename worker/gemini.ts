/**
 * Gemini REST 클라이언트. scripts/에서도 쓰므로 Workers 전용 타입에 의존하지 않는다.
 * 모델은 무료 티어 제공을 공식 가격표에서 확인했다(2026-12-23, ai.google.dev/gemini-api/docs/pricing).
 */
import { EMBEDDING_DIMENSIONS } from '@shared/api/contracts';

export const GEMINI = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  generationModel: 'gemini-helium',
  // 기본 모델이 늦거나 막혔을 때 쓴다. 무료 한도는 모델별로 따로 집계된다.
  fallbackModel: 'gemini-3.5-flash-lite',
  embeddingModel: 'gemini-embedding-2',
  apiRevision: '2026-05-20',
  thinkingLevel: 'low',
  maxOutputTokens: 16_384,
  // 기본 모델은 같은 요청에도 5초에서 60초 이상까지 걸렸다. 오래 기다리지 않고 예비 모델로 넘긴다.
  generateTimeoutMs: 25_000,
  fallbackTimeoutMs: 45_000,
  embedTimeoutMs: 15_000,
  // 같은 모델에는 일시적 과부하(5xx)만 재시도한다. 429는 무료 한도를 더 소모하므로 재시도하지 않는다.
  retryDelaysMs: [800, 2_000],
} as const;

/** message에는 고정 문구만 담는다. 상류 응답 본문이나 키를 넣지 않는다. */
export class GeminiError extends Error {
  constructor(
    readonly kind: 'RATE_LIMITED' | 'UNAVAILABLE',
    message: string,
  ) {
    super(message);
    this.name = 'GeminiError';
  }
}

interface PostOptions {
  timeoutMs: number;
  headers?: Record<string, string>;
  retryDelaysMs?: readonly number[];
}

async function post(apiKey: string, path: string, body: unknown, { timeoutMs, headers = {}, retryDelaysMs = GEMINI.retryDelaysMs }: PostOptions): Promise<unknown> {
  const signal = AbortSignal.timeout(timeoutMs);
  const send = () =>
    fetch(`${GEMINI.baseUrl}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey, ...headers },
      body: JSON.stringify(body),
      signal,
    });
  let res: Response;
  try {
    res = await send();
    for (const delay of retryDelaysMs) {
      if (res.status < 500) break;
      await res.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, delay * (0.75 + Math.random() * 0.5)));
      res = await send();
    }
  } catch {
    throw new GeminiError('UNAVAILABLE', 'Gemini API에 연결하지 못했습니다');
  }
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 429) throw new GeminiError('RATE_LIMITED', 'Gemini 무료 한도를 초과했습니다');
    throw new GeminiError('UNAVAILABLE', `Gemini API 오류(HTTP ${res.status})`);
  }
  try {
    return await res.json();
  } catch {
    throw new GeminiError('UNAVAILABLE', 'Gemini 응답을 해석하지 못했습니다');
  }
}

interface Interaction {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
}

interface GenerateRequest {
  system: string;
  input: string;
  schema: object;
}

/** 기본 모델이 늦거나 과부하이거나 한도를 넘으면 예비 모델로 한 번 더 만든다. */
export async function generateJson(apiKey: string, request: GenerateRequest): Promise<unknown> {
  const startedAt = Date.now();
  try {
    return await generateWith(apiKey, request, GEMINI.generationModel, { timeoutMs: GEMINI.generateTimeoutMs, retryDelaysMs: [] });
  } catch (error) {
    if (!(error instanceof GeminiError)) throw error;
    console.warn(JSON.stringify({ event: 'gemini_fallback', kind: error.kind, message: error.message, ms: Date.now() - startedAt }));
    return generateWith(apiKey, request, GEMINI.fallbackModel, { timeoutMs: GEMINI.fallbackTimeoutMs });
  }
}

/** Interactions API Structured Output. JSON이 깨졌으면 원문을 돌려줘 스키마 검증이 교정하게 한다. */
async function generateWith(apiKey: string, request: GenerateRequest, model: string, options: PostOptions): Promise<unknown> {
  const data = (await post(
    apiKey,
    'interactions',
    {
      model,
      system_instruction: request.system,
      input: request.input,
      response_format: { type: 'text', mime_type: 'application/json', schema: request.schema },
      generation_config: { thinking_level: GEMINI.thinkingLevel, max_output_tokens: GEMINI.maxOutputTokens },
      // 사용자 프롬프트를 상류에 대화 기록으로 남기지 않는다.
      store: false,
    },
    { ...options, headers: { 'api-revision': GEMINI.apiRevision } },
  )) as Interaction | null;
  const text = (data?.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
    .join('');
  if (!text) throw new GeminiError('UNAVAILABLE', 'Gemini가 빈 응답을 반환했습니다');
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// gemini-embedding-2는 taskType 대신 접두어로 검색 질의와 문서를 구분한다.
export const queryText = (query: string) => `task: search result | query: ${query}`;
export const documentText = (title: string, text: string) => `title: ${title} | text: ${text}`;

const embedRequest = (text: string) => ({
  model: `models/${GEMINI.embeddingModel}`,
  content: { parts: [{ text }] },
  output_dimensionality: EMBEDDING_DIMENSIONS,
});

export async function embedTexts(apiKey: string, texts: string[]): Promise<number[][]> {
  const data = (await post(apiKey, `models/${GEMINI.embeddingModel}:batchEmbedContents`, { requests: texts.map(embedRequest) }, { timeoutMs: GEMINI.embedTimeoutMs })) as {
    embeddings?: { values?: number[] }[];
  } | null;
  const vectors = (data?.embeddings ?? []).map((e) => e.values ?? []);
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
    throw new GeminiError('UNAVAILABLE', '임베딩 응답의 개수나 차원이 올바르지 않습니다');
  }
  return vectors;
}
