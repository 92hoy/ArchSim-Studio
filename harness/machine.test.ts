import { type HarnessRun, HarnessRunSchema, type RagSource } from '@shared/api/contracts';
import { PRESETS } from '@shared/dsl';
import { describe, expect, it, vi } from 'vitest';
import { BAD_PATCH, BROKEN_PATCH, GOOD_PATCH } from '../worker/testing/fakes';
import { evidenceQuery, type HarnessDeps, type HarnessStore, QuotaExceededError, resolveApproval, startHarness } from './index';

const commerce = () => structuredClone({ spec: PRESETS['commerce-500k'].spec, workload: PRESETS['commerce-500k'].workload, killed: [] as string[] });
const source = (score: number): RagSource => ({ id: 'p', title: '이중화', score, snippet: 's' });

function setup(patches: unknown[], sources: RagSource[] = [source(0.9)]) {
  const rows = new Map<string, { run: HarnessRun; hash: string | null; consumed: string[] }>();
  const store: HarnessStore = {
    create: async (run) => void rows.set(run.id, { run, hash: null, consumed: [] }),
    save: async (run, _step, hash) => void rows.set(run.id, { ...rows.get(run.id)!, run, hash }),
    claim: async (run, _step, hash) => {
      const row = rows.get(run.id);
      if (row?.run.state !== 'AWAITING_APPROVAL' || row.hash !== hash) return false;
      rows.set(run.id, { run, hash: null, consumed: [...row.consumed, hash] });
      return true;
    },
    wasConsumed: async (id, hash) => rows.get(id)!.consumed.includes(hash),
    load: async (id) => rows.get(id)?.run ?? null,
  };
  let n = 0;
  const proposePatch = vi.fn<HarnessDeps['proposePatch']>(async () => {
    const next = patches.shift();
    if (next === undefined) throw new Error('no patch');
    return next;
  });
  const deps: HarnessDeps = { store, retrieve: vi.fn(async () => sources), proposePatch, randomToken: () => `r${n++}`, hashToken: async (t) => `h(${t})`, newId: () => 'run-1', now: () => '2026-01-01T00:00:00.000Z' };
  return { deps, rows, proposePatch };
}
const states = (run: HarnessRun) => run.steps.map((s) => s.state);
const START = ['DIAGNOSING', 'ANALYZING_RAG', 'PROPOSING_PATCH', 'AWAITING_APPROVAL'];
const approve = (deps: HarnessDeps, approvalToken: string | null, decision: 'approve' | 'reject' = 'approve') => resolveApproval(deps, { runId: 'run-1', approvalToken: approvalToken!, decision });

describe('startHarness', () => {
  it('승인 대기까지 진행하고 예상 Delta를 채운다', async () => {
    const { deps, rows } = setup([GOOD_PATCH]);
    const { run, approvalToken } = await startHarness(deps, commerce());
    expect(states(run)).toEqual(START);
    expect(run).toMatchObject({ patch: GOOD_PATCH, delta: { verdict: 'improved' }, resultSpec: null });
    expect(HarnessRunSchema.safeParse(run).success).toBe(true);
    expect(rows.get('run-1')!.hash).toBe(`h(${approvalToken})`);
    expect(JSON.stringify(run)).not.toContain(approvalToken);
  });
  it('HEALTHY면 근거 검색과 패치 없이 원본으로 VERIFIED', async () => {
    const { deps, proposePatch } = setup([]);
    const { spec, workload } = PRESETS['url-shortener'];
    const { run, approvalToken } = await startHarness(deps, { spec, workload, killed: [] });
    expect(run).toMatchObject({ state: 'VERIFIED', patch: null, resultSpec: spec });
    expect(approvalToken).toBeNull();
    expect(deps.retrieve).not.toHaveBeenCalled();
    expect(proposePatch).not.toHaveBeenCalled();
  });
  it.each([
    [0.649999, 'FAILED_SAFE'],
    [0.65, 'AWAITING_APPROVAL'],
  ])('유사도 %s -> %s', async (score, state) => {
    const { deps } = setup([GOOD_PATCH], [source(score)]);
    expect((await startHarness(deps, commerce())).run.state).toBe(state);
  });
  it('검색 오류와 생성기 오류는 FAILED_SAFE', async () => {
    const a = setup([GOOD_PATCH]);
    a.deps.retrieve = async () => Promise.reject(new Error('down'));
    expect((await startHarness(a.deps, commerce())).run).toMatchObject({ state: 'FAILED_SAFE', failureReason: expect.stringContaining('근거') });
    expect((await startHarness(setup([]).deps, commerce())).run).toMatchObject({ state: 'FAILED_SAFE', failureReason: expect.stringContaining('생성기') });
  });
  it('무료 한도 초과는 나중에 다시 시도하라고 알린다', async () => {
    const quota = async () => Promise.reject(new QuotaExceededError('429'));
    for (const broken of ['retrieve', 'proposePatch'] as const) {
      const { deps } = setup([GOOD_PATCH]);
      deps[broken] = quota;
      expect((await startHarness(deps, commerce())).run).toMatchObject({ state: 'FAILED_SAFE', failureReason: expect.stringMatching(/무료 사용 한도.*다시 시도/) });
    }
  });
  it('검증 이슈로 교정하고, 2회 교정 후에는 실패로 닫는다', async () => {
    const fixed = setup([BROKEN_PATCH, GOOD_PATCH]);
    expect((await startHarness(fixed.deps, commerce())).run.state).toBe('AWAITING_APPROVAL');
    expect(fixed.proposePatch.mock.calls[1]![0].issues.length).toBeGreaterThan(0);
    const failed = setup([{}, BROKEN_PATCH, {}, GOOD_PATCH]);
    expect(await startHarness(failed.deps, commerce())).toMatchObject({ run: { state: 'FAILED_SAFE', patch: null }, approvalToken: null });
    expect(failed.proposePatch).toHaveBeenCalledTimes(3);
  });
  it('검색 질의에 사용자 문자열을 넣지 않는다', () => expect(evidenceQuery([{ code: 'SPOF', nodeIds: ['evil'], message: 'evil' }])).not.toContain('evil'));
});

describe('resolveApproval', () => {
  it('승인하면 재시뮬레이션 후 VERIFIED, 원본은 그대로', async () => {
    const { deps } = setup([GOOD_PATCH]);
    const input = commerce();
    const { approvalToken } = await startHarness(deps, input);
    const { run } = await approve(deps, approvalToken);
    expect(states(run)).toEqual([...START, 'APPLYING_AND_RESIMULATING', 'VERIFIED']);
    expect(run.resultSpec!.nodes.find((n) => n.id === 'order-db')!.replicas).toBe(2);
    expect(run.spec).toEqual(commerce().spec);
    expect(input).toEqual(commerce());
  });
  it('회귀면 롤백 후 새 패치와 새 토큰을 준다', async () => {
    const { deps, proposePatch } = setup([BAD_PATCH, GOOD_PATCH]);
    const first = await startHarness(deps, commerce());
    expect(first.run.delta!.verdict).toBe('regressed');
    const second = await approve(deps, first.approvalToken);
    expect(states(second.run)).toEqual([...START, 'APPLYING_AND_RESIMULATING', 'ROLLING_BACK', 'RETRYING', 'PROPOSING_PATCH', 'AWAITING_APPROVAL']);
    expect(second.run).toMatchObject({ attempt: 1, patch: GOOD_PATCH, resultSpec: null, spec: commerce().spec });
    expect(second.approvalToken).not.toBe(first.approvalToken);
    expect(proposePatch.mock.calls[1]![0].previousFailure).toMatchObject({ patch: BAD_PATCH, reasons: expect.arrayContaining([expect.stringContaining('SPOF_INCREASE')]) });
    await expect(approve(deps, first.approvalToken)).rejects.toMatchObject({ code: 'CONFLICT' });
    for (const forged of ['0.fake', 'fake']) await expect(approve(deps, forged)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect((await approve(deps, second.approvalToken)).run.state).toBe('VERIFIED');
  });
  it('저장된 패치가 스키마를 어기면 롤백한다', async () => {
    const { deps, rows } = setup([GOOD_PATCH, GOOD_PATCH]);
    const { approvalToken } = await startHarness(deps, commerce());
    rows.get('run-1')!.run = { ...rows.get('run-1')!.run, patch: BROKEN_PATCH };
    expect(states((await approve(deps, approvalToken)).run)).toContain('ROLLING_BACK');
  });
  it('재시도 2회를 소진하면 FAILED_SAFE', async () => {
    const { deps } = setup([BAD_PATCH, BAD_PATCH, BAD_PATCH, GOOD_PATCH]);
    let res = await startHarness(deps, commerce());
    for (let i = 0; i < 3; i++) res = await approve(deps, res.approvalToken);
    expect(res).toMatchObject({ run: { state: 'FAILED_SAFE', attempt: 2, patch: null, resultSpec: null, spec: commerce().spec }, approvalToken: null });
    expect(states(res.run).filter((s) => s === 'ROLLING_BACK')).toHaveLength(3);
    expect(states(res.run).filter((s) => s === 'RETRYING')).toHaveLength(2);
  });
  it('거절하면 FAILED_SAFE이고 토큰은 다시 쓸 수 없다', async () => {
    const { deps } = setup([GOOD_PATCH]);
    const { approvalToken } = await startHarness(deps, commerce());
    expect((await approve(deps, approvalToken, 'reject')).run).toMatchObject({ state: 'FAILED_SAFE', resultSpec: null });
    await expect(approve(deps, approvalToken)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('틀린 토큰은 토큰을 소비하지 않고, 없는 실행은 NOT_FOUND', async () => {
    const { deps } = setup([GOOD_PATCH]);
    await expect(approve(deps, 'x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { approvalToken } = await startHarness(deps, commerce());
    await expect(approve(deps, '0.wrong')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect((await approve(deps, approvalToken)).run.state).toBe('VERIFIED');
    await expect(approve(deps, 'wrong')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
