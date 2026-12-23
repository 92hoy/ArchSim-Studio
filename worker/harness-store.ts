import { type HarnessRun, HarnessRunSchema, HarnessStateSchema, type HarnessStep } from '@shared/api/contracts';
import type { HarnessStore } from '../harness';

/** 단계 로그는 harness_step_logs가 원본이므로 run_json에는 중복 저장하지 않는다. */
const serialize = (run: HarnessRun) => JSON.stringify({ ...run, steps: [] });

/**
 * 소비된 토큰의 해시 목록. run_json에만 두며 HarnessRunSchema가 읽을 때 제거하므로 응답에 나오지 않는다.
 * 재사용된 토큰(409)과 발급된 적 없는 토큰(401)을 구분하는 데 쓴다.
 */
const CONSUMED = "COALESCE(json_extract(run_json, '$.consumedTokenHashes'), '[]')";
const CLAIMABLE = "id = ? AND attempt = ? AND state = 'AWAITING_APPROVAL' AND approval_token_hash = ?";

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
          .prepare(`UPDATE harness_runs SET state = ?, attempt = ?, run_json = json_set(?, '$.consumedTokenHashes', json(${CONSUMED})), approval_token_hash = ?, updated_at = ? WHERE id = ?`)
          .bind(run.state, run.attempt, serialize(run), tokenHash, run.updatedAt, run.id),
        insertStep(run.id, step),
      ]);
    },
    async claim(run, step, tokenHash) {
      // batch는 하나의 트랜잭션이다. 로그를 먼저 넣어 두 문장이 같은 조건을 보게 한다.
      const condition = [run.id, run.attempt, tokenHash];
      const [, updated] = await db.batch([
        db
          .prepare(`INSERT INTO harness_step_logs (run_id, attempt, state, detail, created_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM harness_runs WHERE ${CLAIMABLE})`)
          .bind(run.id, step.attempt, step.state, step.detail, step.createdAt, ...condition),
        db
          .prepare(
            `UPDATE harness_runs SET state = ?, run_json = json_set(?, '$.consumedTokenHashes', json_insert(${CONSUMED}, '$[#]', approval_token_hash)), approval_token_hash = NULL, updated_at = ? WHERE ${CLAIMABLE}`,
          )
          .bind(run.state, serialize(run), run.updatedAt, ...condition),
      ]);
      return updated?.meta.changes === 1;
    },
    async wasConsumed(runId, tokenHash) {
      const row = await db.prepare(`SELECT 1 AS hit FROM harness_runs, json_each(${CONSUMED}) AS consumed WHERE harness_runs.id = ? AND consumed.value = ?`).bind(runId, tokenHash).first();
      return row !== null;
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
