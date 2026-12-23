import { z } from 'zod';
import { ValidationIssueSchema } from '../dsl/invariants';
import { ArchPatchSchema } from '../dsl/patch';
import { PRESET_IDS } from '../dsl/presets';
import { ArchSpecSchema, IdSchema, WorkloadSchema } from '../dsl/schema';
import { DeltaReportSchema } from '../simulator/delta';
import { SimResultSchema } from '../simulator/simulate';

export const RAG_MIN_SIMILARITY = 0.65;
export const EMBEDDING_DIMENSIONS = 768;
export const MAX_HARNESS_RETRIES = 2;

export const ERROR_CODES = ['INVALID_REQUEST', 'NOT_FOUND', 'CONFLICT', 'UNAUTHORIZED', 'RATE_LIMITED', 'LLM_UNAVAILABLE', 'VALIDATION_FAILED', 'INSUFFICIENT_EVIDENCE', 'INTERNAL'] as const;
/** 모든 /api 오류 응답 본문. HTTP 상태: 400,404,409,401,429,503,422,422,500 순. */
export const ApiErrorSchema = z.object({
  error: z.object({ code: z.enum(ERROR_CODES), message: z.string(), issues: z.array(ValidationIssueSchema).optional() }),
});

export const PresetIdSchema = z.enum(PRESET_IDS);
export const KilledSchema = z.array(IdSchema).max(40).default([]);

export const RagSourceSchema = z.object({ id: z.string(), title: z.string(), score: z.number(), snippet: z.string() });

// POST /api/generate
export const GenerateRequestSchema = z.strictObject({ prompt: z.string().trim().min(5).max(2000) });
export const GenerateResponseSchema = z.object({
  spec: ArchSpecSchema,
  corrections: z.number().int().min(0).max(2),
  cache: z.enum(['L1', 'L2', 'MISS']),
  sources: z.array(RagSourceSchema),
});

// Harness
export const HARNESS_STATES = [
  'DIAGNOSING',
  'ANALYZING_RAG',
  'PROPOSING_PATCH',
  'AWAITING_APPROVAL',
  'APPLYING_AND_RESIMULATING',
  'VERIFIED',
  'ROLLING_BACK',
  'RETRYING',
  'FAILED_SAFE',
] as const;
export const HarnessStateSchema = z.enum(HARNESS_STATES);
export const DIAGNOSIS_CODES = ['SPOF', 'SATURATION', 'STAMPEDE_RISK', 'QUEUE_BACKLOG', 'SYNC_OUTAGE', 'HIGH_LATENCY', 'HEALTHY'] as const;
export const DiagnosisSchema = z.object({ code: z.enum(DIAGNOSIS_CODES), nodeIds: z.array(z.string()), message: z.string() });
export const HarnessStepSchema = z.object({ attempt: z.number().int(), state: HarnessStateSchema, detail: z.string(), createdAt: z.string() });
export const HarnessRunSchema = z.object({
  id: z.string(),
  state: HarnessStateSchema,
  /** 0 = 최초 시도, 최대 MAX_HARNESS_RETRIES */
  attempt: z.number().int().min(0).max(MAX_HARNESS_RETRIES),
  spec: ArchSpecSchema,
  workload: WorkloadSchema,
  killed: KilledSchema,
  diagnoses: z.array(DiagnosisSchema),
  sources: z.array(RagSourceSchema),
  patch: ArchPatchSchema.nullable(),
  /** 승인 카드에 보여줄 예상 효과 */
  delta: DeltaReportSchema.nullable(),
  /** VERIFIED일 때만 채워진다 */
  resultSpec: ArchSpecSchema.nullable(),
  failureReason: z.string().nullable(),
  steps: z.array(HarnessStepSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
// POST /api/harness/start
export const HarnessStartRequestSchema = z.strictObject({ spec: z.unknown(), workload: WorkloadSchema, killed: KilledSchema });
/** start/approve 응답. AWAITING_APPROVAL일 때만 새 1회용 토큰을 준다. GET /api/harness/:runId는 HarnessRun만 반환한다. */
export const HarnessActionResponseSchema = z.object({ run: HarnessRunSchema, approvalToken: z.string().nullable() });
// POST /api/harness/approve
export const HarnessApproveRequestSchema = z.strictObject({ runId: z.string().min(1).max(64), approvalToken: z.string().min(1).max(128), decision: z.enum(['approve', 'reject']) });

// POST /api/snapshots -> SnapshotSchema, GET /api/snapshots -> { snapshots }, GET /api/snapshots/:id -> SnapshotSchema
export const SnapshotCreateRequestSchema = z.strictObject({ name: z.string().trim().min(1).max(80), spec: z.unknown(), workload: WorkloadSchema });
export const SnapshotSchema = z.object({ id: z.string(), name: z.string(), spec: ArchSpecSchema, workload: WorkloadSchema, createdAt: z.string() });
export const SnapshotListResponseSchema = z.object({ snapshots: z.array(SnapshotSchema.pick({ id: true, name: true, createdAt: true })) });

// Eval. evals/export_report.py가 이 형식으로 출력한다.
export const EVAL_GATES = { schemaValidity: 0.9, diagnosisAccuracy: 0.85, hallucinationRate: 0.05, guardrailPassRate: 0.95 } as const;
const Rate = z.number().min(0).max(1);
export const EvalReportSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  /** offline-mock은 실제 LLM 품질 측정이 아니다. UI는 이를 명시한다. */
  mode: z.enum(['offline-mock', 'live-gemini']),
  total: z.number().int(),
  metrics: z.object({ schemaValidity: Rate, diagnosisAccuracy: Rate, hallucinationRate: Rate, guardrailPassRate: Rate }),
  judgeScore: Rate.nullable(),
  passed: z.boolean(),
  failures: z.array(z.object({ scenarioId: z.string(), reason: z.string() })),
});
/** GET /api/eval. 기록이 없으면 latest=null. POST는 EVAL_INGEST_TOKEN Bearer가 필요하며 미설정이면 401. */
export const EvalResponseSchema = z.object({ latest: EvalReportSchema.nullable(), history: z.array(EvalReportSchema) });

export { ArchPatchSchema, DeltaReportSchema, SimResultSchema };
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type RagSource = z.infer<typeof RagSourceSchema>;
export type GenerateResponse = z.infer<typeof GenerateResponseSchema>;
export type HarnessState = z.infer<typeof HarnessStateSchema>;
export type Diagnosis = z.infer<typeof DiagnosisSchema>;
export type HarnessStep = z.infer<typeof HarnessStepSchema>;
export type HarnessRun = z.infer<typeof HarnessRunSchema>;
export type HarnessActionResponse = z.infer<typeof HarnessActionResponseSchema>;
export type Snapshot = z.infer<typeof SnapshotSchema>;
export type EvalReport = z.infer<typeof EvalReportSchema>;
export type EvalResponse = z.infer<typeof EvalResponseSchema>;
