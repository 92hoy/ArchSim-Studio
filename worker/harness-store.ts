import { type HarnessRun, HarnessRunSchema, HarnessStateSchema, type HarnessStep } from '@shared/api/contracts';
import type { HarnessStore } from '../harness';

/** 단계 로그는 harness_step_logs가 원본이므로 run_json에는 중복 저장하지 않는다. */
const serialize = (run: HarnessRun) => JSON.stringify({ ...run, steps: [] });

export function createHarnessStore(db: D1Database): HarnessStore {
  const insertStep = (runId: string, step: HarnessStep) =>
    db.prepare('INSERT INTO harness_step_logs (run_id, attempt, state, detail, created_at) VALUES (?, ?, ?, ?, ?)').bind(runId, step.attempt, step.state, step.detail, step.createdAt);
  return {
    async create(run, step) {
      await db.batch([
        db
          .prepare('INSERT INTO harness_runs (id, state, attempt, run_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(run.id, run.state, run.attempt, serialize(run), run.createdAt, run.updatedAt),
        insertStep(run.id, step),
      ]);
    },
    async save(run, step, tokenHash) {
      await db.batch([
        db
          .prepare('UPDATE harness_runs SET state = ?, attempt = ?, run_json = ?, approval_token_hash = ?, updated_at = ? WHERE id = ?')
          .bind(run.state, run.attempt, serialize(run), tokenHash, run.updatedAt, run.id),
        insertStep(run.id, step),
      ]);
    },
    async claim(runId, tokenHash, next, at) {
      const { meta } = await db
        .prepare("UPDATE harness_runs SET state = ?, approval_token_hash = NULL, updated_at = ? WHERE id = ? AND state = 'AWAITING_APPROVAL' AND approval_token_hash = ?")
        .bind(next, at, runId, tokenHash)
        .run();
      return meta.changes === 1;
    },
    async load(runId) {
      const [runs, steps] = await db.batch<Record<string, unknown>>([
        db.prepare('SELECT state, run_json FROM harness_runs WHERE id = ?').bind(runId),
        db.prepare('SELECT attempt, state, detail, created_at AS createdAt FROM harness_step_logs WHERE run_id = ? ORDER BY id').bind(runId),
      ]);
      const row = runs?.results[0];
      if (!row) return null;
      return HarnessRunSchema.parse({ ...JSON.parse(String(row.run_json)), state: HarnessStateSchema.parse(row.state), steps: steps?.results ?? [] });
    },
  };
}
