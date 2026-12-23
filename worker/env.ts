/** 모든 바인딩은 선택적으로 다룬다. 없으면 해당 기능만 실패로 닫힌다. */
export interface Env {
  DB?: D1Database;
  ARCHSIM_CACHE?: KVNamespace;
  VECTORIZE?: Vectorize;
  RATE_LIMITER?: RateLimit;
  ASSETS?: Fetcher;
  GEMINI_API_KEY?: string;
  EVAL_INGEST_TOKEN?: string;
}
export type AppEnv = { Bindings: Env };
