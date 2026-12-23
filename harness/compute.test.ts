import { PRESETS } from '@shared/dsl';
import { beforeEach, expect, it, vi } from 'vitest';
import { TOOLS } from '../mcp/tools';
import { simulate } from '../shared/simulator/simulate';
import { GOOD_PATCH } from '../worker/testing/fakes';
import { type HarnessStore, startHarness } from './index';

vi.mock('../shared/simulator/simulate', async (original) => {
  const actual = await original<typeof import('../shared/simulator/simulate')>();
  return { ...actual, simulate: vi.fn(actual.simulate) };
});
beforeEach(() => {
  vi.mocked(simulate).mockClear();
});

const { spec, workload } = PRESETS['commerce-500k'];

it('simulate_architecture는 기준 1회와 캐시 장애 가정 1회만 계산한다', () => {
  TOOLS.find((t) => t.name === 'simulate_architecture')!.call({ spec, workload });
  expect(simulate).toHaveBeenCalledTimes(2);
});
it('harness start는 기준 결과를 진단과 패치 비교에 재사용한다', async () => {
  const store: HarnessStore = { create: async () => {}, save: async () => {}, claim: async () => false, wasConsumed: async () => false, load: async () => null };
  const { run } = await startHarness(
    { store, retrieve: async () => [{ id: 'p', title: 't', score: 1, snippet: 's' }], proposePatch: async () => GOOD_PATCH, randomToken: () => 't', hashToken: async (t) => t, newId: () => 'r', now: () => '' },
    { spec, workload, killed: [] },
  );
  expect(run.state).toBe('AWAITING_APPROVAL');
  // 기준, 캐시 장애 가정, 패치 적용 후
  expect(simulate).toHaveBeenCalledTimes(3);
});
