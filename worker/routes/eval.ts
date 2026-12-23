import { type EvalReport, EvalReportSchema, type EvalResponse } from '@shared/api/contracts';
import { Hono } from 'hono';
import { constantTimeEqual } from '../crypto';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { rateLimit, readBody, requireDb } from '../http';

const HISTORY_LIMIT = 20;

export const evalRoutes = new Hono<AppEnv>()
  .post('/', rateLimit, async (c) => {
    const expected = c.env.EVAL_INGEST_TOKEN;
    const given = /^Bearer (.+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    if (!expected || !given || !(await constantTimeEqual(given, expected))) throw new ApiFailure('UNAUTHORIZED', '평가 업로드 권한이 없습니다');

    const report = await readBody(c, EvalReportSchema);
    const createdAt = new Date(report.createdAt);
    if (Number.isNaN(createdAt.getTime())) throw new ApiFailure('INVALID_REQUEST', 'createdAt이 올바른 시각이 아닙니다');
    // CI 재시도가 안전하도록 같은 id는 덮어쓴다. 정렬이 맞도록 시각은 UTC로 통일한다.
    const stored: EvalReport = { ...report, createdAt: createdAt.toISOString() };
    await requireDb(c)
      .prepare(
        'INSERT INTO eval_runs (id, report_json, passed, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET report_json = excluded.report_json, passed = excluded.passed, created_at = excluded.created_at',
      )
      .bind(stored.id, JSON.stringify(stored), stored.passed ? 1 : 0, stored.createdAt)
      .run();
    return c.json(stored, 201);
  })
  .get('/', async (c) => {
    const { results } = await requireDb(c).prepare('SELECT report_json FROM eval_runs ORDER BY created_at DESC LIMIT ?').bind(HISTORY_LIMIT).all<{ report_json: string }>();
    const history = results.map((r) => EvalReportSchema.parse(JSON.parse(r.report_json)));
    return c.json({ latest: history[0] ?? null, history } satisfies EvalResponse);
  });
