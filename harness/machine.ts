import { type HarnessActionResponse, type HarnessRun, type HarnessState, type HarnessStep, MAX_HARNESS_RETRIES } from '@shared/api/contracts';
import { applyPatch, type ArchPatch, ArchPatchSchema, type ValidationIssue, withSelfCorrection } from '@shared/dsl';
import { buildDeltaReport, type DeltaReport, diagnose, type SimResult, simulate } from '@shared/simulator';
import { evidenceQuery, selectEvidence } from './evidence';
import { zodIssues } from './issues';
import { type HarnessDeps, HarnessError, type HarnessInput, type PreviousFailure, QuotaExceededError } from './types';

export const TRANSITIONS: Record<HarnessState, readonly HarnessState[]> = {
  DIAGNOSING: ['ANALYZING_RAG', 'VERIFIED'],
  ANALYZING_RAG: ['PROPOSING_PATCH', 'FAILED_SAFE'],
  PROPOSING_PATCH: ['AWAITING_APPROVAL', 'FAILED_SAFE'],
  AWAITING_APPROVAL: ['APPLYING_AND_RESIMULATING', 'FAILED_SAFE'],
  APPLYING_AND_RESIMULATING: ['VERIFIED', 'ROLLING_BACK'],
  ROLLING_BACK: ['RETRYING', 'FAILED_SAFE'],
  RETRYING: ['PROPOSING_PATCH'],
  VERIFIED: [],
  FAILED_SAFE: [],
};

type RunChanges = Partial<Pick<HarnessRun, 'attempt' | 'diagnoses' | 'sources' | 'patch' | 'delta' | 'resultSpec' | 'failureReason'>>;

function advance(run: HarnessRun, at: string, state: HarnessState, detail: string, changes: RunChanges = {}): { run: HarnessRun; step: HarnessStep } {
  if (!TRANSITIONS[run.state].includes(state)) throw new Error(`허용되지 않은 전이: ${run.state} -> ${state}`);
  const step = { attempt: changes.attempt ?? run.attempt, state, detail, createdAt: at };
  return { run: { ...run, ...changes, state, updatedAt: at, steps: [...run.steps, step] }, step };
}

async function move(deps: HarnessDeps, run: HarnessRun, state: HarnessState, detail: string, changes: RunChanges = {}, tokenHash: string | null = null): Promise<HarnessRun> {
  const next = advance(run, deps.now(), state, detail, changes);
  await deps.store.save(next.run, next.step, tokenHash);
  return next.run;
}

/** 원본 spec의 시뮬레이션. 요청마다 한 번만 계산해 진단과 패치 비교에 함께 쓴다. */
const simulateBaseline = ({ spec, workload, killed }: HarnessInput) => simulate(spec, workload, { killed });

const failSafe = async (deps: HarnessDeps, run: HarnessRun, reason: string): Promise<HarnessActionResponse> => ({
  run: await move(deps, run, 'FAILED_SAFE', reason, { failureReason: reason }),
  approvalToken: null,
});

const failureText = (error: unknown, fallback: string) => (error instanceof QuotaExceededError ? 'AI 무료 사용 한도를 초과했습니다. 나중에 다시 시도해 주세요.' : fallback);

/** 진단부터 승인 대기까지 진행한다. */
export async function startHarness(deps: HarnessDeps, input: HarnessInput): Promise<HarnessActionResponse> {
  const at = deps.now();
  const step = { attempt: 0, state: 'DIAGNOSING' as const, detail: '진단 시작', createdAt: at };
  let run: HarnessRun = {
    id: deps.newId(),
    state: 'DIAGNOSING',
    attempt: 0,
    spec: input.spec,
    workload: input.workload,
    killed: input.killed,
    diagnoses: [],
    sources: [],
    patch: null,
    delta: null,
    resultSpec: null,
    failureReason: null,
    steps: [step],
    createdAt: at,
    updatedAt: at,
  };
  await deps.store.create(run, step);

  const baseline = simulateBaseline(run);
  const diagnoses = diagnose(run.spec, run.workload, { killed: run.killed }, baseline);
  if (diagnoses.every((d) => d.code === 'HEALTHY')) {
    run = await move(deps, run, 'VERIFIED', '문제가 없어 패치 없이 종료', { diagnoses, resultSpec: run.spec });
    return { run, approvalToken: null };
  }

  run = await move(deps, run, 'ANALYZING_RAG', `진단: ${diagnoses.map((d) => d.code).join(', ')}`, { diagnoses });
  let sources: HarnessRun['sources'];
  try {
    sources = selectEvidence(await deps.retrieve(evidenceQuery(diagnoses)));
  } catch (error) {
    return failSafe(deps, run, failureText(error, '근거 검색에 실패해 패치를 제안하지 않습니다'));
  }
  if (!sources.length) return failSafe(deps, run, '신뢰할 수 있는 근거가 없어 패치를 제안하지 않습니다');
  return propose(deps, run, baseline, `근거 ${sources.length}건 확보`, { sources }, null);
}

async function propose(deps: HarnessDeps, previous: HarnessRun, baseline: SimResult, detail: string, changes: RunChanges, previousFailure: PreviousFailure | null): Promise<HarnessActionResponse> {
  const run = await move(deps, previous, 'PROPOSING_PATCH', detail, changes);
  const { spec, workload, killed, diagnoses, sources } = run;
  let result;
  try {
    result = await withSelfCorrection(
      (issues) => deps.proposePatch({ spec, workload, killed, diagnoses, sources, issues, previousFailure }),
      (raw) => evaluatePatch(run, baseline, raw),
    );
  } catch (error) {
    return failSafe(deps, run, failureText(error, '패치 생성기를 사용할 수 없습니다'));
  }
  if (!result.ok) return failSafe(deps, run, `유효한 패치를 만들지 못했습니다(교정 ${result.corrections}회)`);

  const approvalToken = deps.randomToken();
  const { patch, report } = result.value;
  const waiting = await move(deps, run, 'AWAITING_APPROVAL', `승인 대기: ${patch.title} (예상 ${report.verdict})`, { patch, delta: report }, await deps.hashToken(approvalToken));
  return { run: waiting, approvalToken };
}

type Evaluated = { ok: true; value: { patch: ArchPatch; report: DeltaReport; spec: HarnessRun['spec'] } } | { ok: false; issues: ValidationIssue[] };

/** 스키마·불변식만 거른다. 회귀는 예상 Delta로 사람에게 보여주고 승인 후 가드가 판정한다. */
function evaluatePatch(run: HarnessRun, baseline: SimResult, raw: unknown): Evaluated {
  const parsed = ArchPatchSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) };
  const applied = applyPatch(run.spec, parsed.data);
  if (!applied.ok) return applied;
  const report = buildDeltaReport(baseline, simulate(applied.spec, run.workload, { killed: run.killed }));
  return { ok: true, value: { patch: parsed.data, report, spec: applied.spec } };
}

export async function resolveApproval(deps: HarnessDeps, input: { runId: string; approvalToken: string; decision: 'approve' | 'reject' }): Promise<HarnessActionResponse> {
  const { runId, approvalToken, decision } = input;
  const stored = await deps.store.load(runId);
  if (!stored) throw new HarnessError('NOT_FOUND', '실행을 찾을 수 없습니다');

  const tokenHash = await deps.hashToken(approvalToken);
  const reason = '사용자가 패치를 거절했습니다';
  const decide = () =>
    decision === 'approve'
      ? advance(stored, deps.now(), 'APPLYING_AND_RESIMULATING', '승인됨: 적용 후 재시뮬레이션')
      : advance(stored, deps.now(), 'FAILED_SAFE', reason, { failureReason: reason });
  const next = stored.state === 'AWAITING_APPROVAL' ? decide() : null;
  if (!next || !(await deps.store.claim(next.run, next.step, tokenHash))) {
    if (await deps.store.wasConsumed(runId, tokenHash)) throw new HarnessError('CONFLICT', '이미 사용한 승인 토큰입니다');
    throw new HarnessError('UNAUTHORIZED', '승인 토큰이 올바르지 않습니다');
  }
  const { run } = next;
  if (decision === 'reject') return { run, approvalToken: null };

  const baseline = simulateBaseline(run);
  const evaluated = evaluatePatch(run, baseline, run.patch);
  if (evaluated.ok && evaluated.value.report.verdict !== 'regressed') {
    const { spec, report } = evaluated.value;
    return { run: await move(deps, run, 'VERIFIED', `검증 완료: ${report.verdict}`, { resultSpec: spec, delta: report }), approvalToken: null };
  }

  const reasons = evaluated.ok ? evaluated.value.report.regressions.map((r) => `${r.code}: ${r.message}`) : evaluated.issues.map((i) => `${i.code}: ${i.message}`);
  const previousFailure = run.patch && { patch: run.patch, reasons };
  const rolledBack = await move(deps, run, 'ROLLING_BACK', `원본 유지. ${reasons.join(' / ')}`, { patch: null, delta: null });
  if (rolledBack.attempt >= MAX_HARNESS_RETRIES) return failSafe(deps, rolledBack, `재시도 ${MAX_HARNESS_RETRIES}회를 모두 사용했습니다`);
  const attempt = rolledBack.attempt + 1;
  const retrying = await move(deps, rolledBack, 'RETRYING', `재시도 ${attempt}/${MAX_HARNESS_RETRIES}`, { attempt });
  return propose(deps, retrying, baseline, '새 패치 생성', {}, previousFailure);
}
