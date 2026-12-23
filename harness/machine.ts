import { type HarnessActionResponse, type HarnessRun, type HarnessState, MAX_HARNESS_RETRIES } from '@shared/api/contracts';
import { type ArchPatch, ArchPatchSchema, type ValidationIssue, withSelfCorrection } from '@shared/dsl';
import { type DeltaReport, diagnose, verifyPatch } from '@shared/simulator';
import { evidenceQuery, selectEvidence } from './evidence';
import { zodIssues } from './issues';
import { type HarnessDeps, HarnessError, type HarnessInput, type PreviousFailure } from './types';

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

async function move(deps: HarnessDeps, run: HarnessRun, state: HarnessState, detail: string, changes: RunChanges = {}, tokenHash: string | null = null): Promise<HarnessRun> {
  if (!TRANSITIONS[run.state].includes(state)) throw new Error(`허용되지 않은 전이: ${run.state} -> ${state}`);
  const at = deps.now();
  const attempt = changes.attempt ?? run.attempt;
  const step = { attempt, state, detail, createdAt: at };
  const next: HarnessRun = { ...run, ...changes, state, updatedAt: at, steps: [...run.steps, step] };
  await deps.store.save(next, step, tokenHash);
  return next;
}

const failSafe = async (deps: HarnessDeps, run: HarnessRun, reason: string): Promise<HarnessActionResponse> => ({
  run: await move(deps, run, 'FAILED_SAFE', reason, { failureReason: reason }),
  approvalToken: null,
});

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

  const diagnoses = diagnose(run.spec, run.workload, { killed: run.killed });
  if (diagnoses.every((d) => d.code === 'HEALTHY')) {
    run = await move(deps, run, 'VERIFIED', '문제가 없어 패치 없이 종료', { diagnoses, resultSpec: run.spec });
    return { run, approvalToken: null };
  }

  run = await move(deps, run, 'ANALYZING_RAG', `진단: ${diagnoses.map((d) => d.code).join(', ')}`, { diagnoses });
  let sources: HarnessRun['sources'];
  try {
    sources = selectEvidence(await deps.retrieve(evidenceQuery(diagnoses)));
  } catch {
    return failSafe(deps, run, '근거 검색에 실패해 패치를 제안하지 않습니다');
  }
  if (!sources.length) return failSafe(deps, run, '신뢰할 수 있는 근거가 없어 패치를 제안하지 않습니다');
  return propose(deps, run, `근거 ${sources.length}건 확보`, { sources }, null);
}

async function propose(deps: HarnessDeps, previous: HarnessRun, detail: string, changes: RunChanges, previousFailure: PreviousFailure | null): Promise<HarnessActionResponse> {
  const run = await move(deps, previous, 'PROPOSING_PATCH', detail, changes);
  const { spec, workload, killed, diagnoses, sources } = run;
  let result;
  try {
    result = await withSelfCorrection(
      (issues) => deps.proposePatch({ spec, workload, killed, diagnoses, sources, issues, previousFailure }),
      (raw) => evaluatePatch(run, raw),
    );
  } catch {
    return failSafe(deps, run, '패치 생성기를 사용할 수 없습니다');
  }
  if (!result.ok) return failSafe(deps, run, `유효한 패치를 만들지 못했습니다(교정 ${result.corrections}회)`);

  // 접두어의 시도 번호로 이전 시도의 토큰 재사용(409)과 잘못된 토큰(401)을 구분한다.
  const approvalToken = `${run.attempt}.${deps.randomToken()}`;
  const { patch, report } = result.value;
  const waiting = await move(deps, run, 'AWAITING_APPROVAL', `승인 대기: ${patch.title} (예상 ${report.verdict})`, { patch, delta: report }, await deps.hashToken(approvalToken));
  return { run: waiting, approvalToken };
}

type Evaluated = { ok: true; value: { patch: ArchPatch; report: DeltaReport; spec: HarnessRun['spec'] } } | { ok: false; issues: ValidationIssue[] };

/** 스키마·불변식만 거른다. 회귀는 예상 Delta로 사람에게 보여주고 승인 후 가드가 판정한다. */
function evaluatePatch(run: HarnessRun, raw: unknown): Evaluated {
  const parsed = ArchPatchSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) };
  const verified = verifyPatch(run.spec, parsed.data, run.workload, { killed: run.killed });
  return verified.ok ? { ok: true, value: { patch: parsed.data, report: verified.report, spec: verified.spec } } : verified;
}

export async function resolveApproval(deps: HarnessDeps, input: { runId: string; approvalToken: string; decision: 'approve' | 'reject' }): Promise<HarnessActionResponse> {
  const { runId, approvalToken, decision } = input;
  const claimed = await deps.store.claim(runId, await deps.hashToken(approvalToken), decision === 'approve' ? 'APPLYING_AND_RESIMULATING' : 'FAILED_SAFE', deps.now());
  const stored = await deps.store.load(runId);
  if (!stored) throw new HarnessError('NOT_FOUND', '실행을 찾을 수 없습니다');
  if (!claimed) {
    if (stored.state !== 'AWAITING_APPROVAL') throw new HarnessError('CONFLICT', '이미 처리되었거나 승인 대기 상태가 아닙니다');
    const issuedFor = /^(\d)\./.exec(approvalToken)?.[1];
    if (issuedFor !== undefined && Number(issuedFor) < stored.attempt) throw new HarnessError('CONFLICT', '이전 시도의 토큰은 다시 쓸 수 없습니다');
    throw new HarnessError('UNAUTHORIZED', '승인 토큰이 올바르지 않습니다');
  }

  // claim이 상태 열을 먼저 옮겼다. 전이 검사와 로그는 승인 대기 상태에서 이어간다.
  const waiting: HarnessRun = { ...stored, state: 'AWAITING_APPROVAL' };
  if (decision === 'reject') return failSafe(deps, waiting, '사용자가 패치를 거절했습니다');

  const run = await move(deps, waiting, 'APPLYING_AND_RESIMULATING', '승인됨: 적용 후 재시뮬레이션');
  const evaluated = evaluatePatch(run, run.patch);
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
  return propose(deps, retrying, '새 패치 생성', {}, previousFailure);
}
