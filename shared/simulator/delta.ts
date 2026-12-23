import { z } from 'zod';
import { type ValidationIssue, ValidationIssueSchema } from '../dsl/invariants';
import { type ArchPatch, applyPatch } from '../dsl/patch';
import type { ArchSpec, Workload } from '../dsl/schema';
import { type SimOptions, type SimResult, simulate } from './simulate';

export const REGRESSION_CODES = ['AVAILABILITY_DROP', 'P95_REGRESSION', 'SPOF_INCREASE', 'SCHEMA_ERROR'] as const;
export const P95_REGRESSION_RATIO = 0.1;
const EPSILON = 1e-9;

const KpiSchema = z.object({
  availability: z.number(),
  p95Ms: z.number(),
  spofCount: z.number(),
  maxUtilization: z.number(),
  monthlyUsd: z.number(),
});
export const DeltaReportSchema = z.object({
  before: KpiSchema,
  after: KpiSchema,
  delta: KpiSchema,
  regressions: z.array(z.object({ code: z.enum(REGRESSION_CODES), message: z.string() })),
  verdict: z.enum(['improved', 'neutral', 'regressed']),
});
export type DeltaReport = z.infer<typeof DeltaReportSchema>;
export type Kpi = z.infer<typeof KpiSchema>;

export const toKpi = (r: SimResult): Kpi => ({
  availability: r.availability,
  p95Ms: r.p95Ms,
  spofCount: r.spofIds.length,
  maxUtilization: r.maxUtilization,
  monthlyUsd: r.cost.total,
});

/** 패치 전/후 비교 + 회귀 가드. */
export function buildDeltaReport(beforeResult: SimResult, afterResult: SimResult): DeltaReport {
  const before = toKpi(beforeResult);
  const after = toKpi(afterResult);
  const delta: Kpi = {
    availability: after.availability - before.availability,
    p95Ms: after.p95Ms - before.p95Ms,
    spofCount: after.spofCount - before.spofCount,
    maxUtilization: after.maxUtilization - before.maxUtilization,
    monthlyUsd: after.monthlyUsd - before.monthlyUsd,
  };
  const regressions: DeltaReport['regressions'] = [];
  if (delta.availability < -EPSILON) regressions.push({ code: 'AVAILABILITY_DROP', message: `가용성 ${(before.availability * 100).toFixed(3)}% → ${(after.availability * 100).toFixed(3)}%` });
  if (after.p95Ms >= before.p95Ms * (1 + P95_REGRESSION_RATIO) - EPSILON && delta.p95Ms > EPSILON) regressions.push({ code: 'P95_REGRESSION', message: `p95 ${before.p95Ms.toFixed(1)}ms → ${after.p95Ms.toFixed(1)}ms` });
  if (delta.spofCount > 0) regressions.push({ code: 'SPOF_INCREASE', message: `SPOF ${before.spofCount} → ${after.spofCount}` });
  const improved = delta.availability > EPSILON || delta.p95Ms < -EPSILON || delta.spofCount < 0 || delta.maxUtilization < -EPSILON || delta.monthlyUsd < -EPSILON;
  return { before, after, delta, regressions, verdict: regressions.length ? 'regressed' : improved ? 'improved' : 'neutral' };
}

export type PatchVerification = { ok: true; spec: ArchSpec; report: DeltaReport } | { ok: false; issues: ValidationIssue[] };
export const PatchFailureSchema = z.object({ ok: z.literal(false), issues: z.array(ValidationIssueSchema) });

export function verifyPatch(spec: ArchSpec, patch: ArchPatch, workload: Workload, options: SimOptions = {}): PatchVerification {
  const applied = applyPatch(spec, patch);
  if (!applied.ok) return applied;
  return { ok: true, spec: applied.spec, report: buildDeltaReport(simulate(spec, workload, options), simulate(applied.spec, workload, options)) };
}
