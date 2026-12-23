import { parseArchitecture, type ArchSpec } from '@shared/dsl';
import type { Context, MiddlewareHandler } from 'hono';
import type { z } from 'zod';
import { zodIssues } from '../harness';
import { isLocalOrigin } from '../mcp/origin';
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

/**
 * 다른 사이트가 방문자의 브라우저로 쓰기 요청을 보내지 못하게 한다.
 * application/json은 브라우저 단순 요청이 될 수 없어 preflight에서 막히고, Origin 검사가 이를 한 번 더 막는다.
 */
export const guardWrites: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin');
    if (origin !== undefined && origin !== new URL(c.req.url).origin && !isLocalOrigin(origin)) throw new ApiFailure('INVALID_REQUEST', '허용되지 않은 출처의 요청입니다');
    const mediaType = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') throw new ApiFailure('INVALID_REQUEST', 'Content-Type은 application/json이어야 합니다');
  }
  await next();
};

/** IP별 한도. scope가 다르면 한도를 따로 센다. */
export async function withinRateLimit(c: Context<AppEnv>, scope: 'api' | 'mcp'): Promise<boolean> {
  const limiter = c.env.RATE_LIMITER;
  if (!limiter) return true;
  return (await limiter.limit({ key: `${scope}:${c.req.header('cf-connecting-ip') ?? 'unknown'}` })).success;
}

/** 쓰기·LLM 라우트 공용. */
export const rateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await withinRateLimit(c, 'api'))) throw new ApiFailure('RATE_LIMITED', '요청이 너무 많습니다. 잠시 후 다시 시도하세요');
  await next();
};
