import { parseArchitecture, type ArchSpec } from '@shared/dsl';
import type { Context, MiddlewareHandler } from 'hono';
import type { z } from 'zod';
import { zodIssues } from '../harness';
import type { AppEnv } from './env';
import { ApiFailure } from './errors';

export async function readBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = JSON.parse(await c.req.text());
  } catch {
    throw new ApiFailure('INVALID_REQUEST', '요청 본문이 올바른 JSON이 아닙니다');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiFailure('INVALID_REQUEST', '요청 형식이 올바르지 않습니다', zodIssues(parsed.error));
  return parsed.data;
}

export function requireSpec(raw: unknown): ArchSpec {
  const parsed = parseArchitecture(raw);
  if (!parsed.ok) throw new ApiFailure('VALIDATION_FAILED', '아키텍처 검증에 실패했습니다', parsed.issues);
  return parsed.spec;
}

export function requireDb(c: Context<AppEnv>): D1Database {
  if (!c.env.DB) throw new ApiFailure('INTERNAL', '데이터베이스를 사용할 수 없습니다');
  return c.env.DB;
}

/** 쓰기·LLM 라우트 공용. IP별 한도를 라우트 전체가 공유한다. */
export const rateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const limiter = c.env.RATE_LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: c.req.header('cf-connecting-ip') ?? 'unknown' });
    if (!success) throw new ApiFailure('RATE_LIMITED', '요청이 너무 많습니다. 잠시 후 다시 시도하세요');
  }
  await next();
};
