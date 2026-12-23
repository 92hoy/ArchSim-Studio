import { describe, expect, it } from 'vitest';
import { handle } from '../cli';
import { type ArchPatch, type ArchSpec, PRESET_IDS, PRESETS, type Workload } from '../dsl';
import { buildDeltaReport, diagnose, mm1Latency, nodeCapacity, peakTps, scalingEfficiency, simulate, verifyPatch } from './index';

const { spec, workload } = PRESETS['commerce-500k'];
const run = (killed: string[] = [], w: Workload = workload, s: ArchSpec = spec) => simulate(s, w, { killed });
const at = (r: ReturnType<typeof run>, id: string) => r.nodes.find((n) => n.id === id)!;
const patch = (...ops: ArchPatch['ops']): ArchPatch => ({ title: 't', rationale: 'r', ops });

describe('공식', () => {
  it('Peak TPS', () => expect(peakTps({ dau: 864_000, peakFactor: 3 })).toBe(900));
  it('스케일링 효율은 r=11에서 고정', () => {
    expect(scalingEfficiency(1)).toBe(1);
    expect(scalingEfficiency(11)).toBeCloseTo(0.7);
    expect(scalingEfficiency(20)).toBeCloseTo(0.7);
    expect(nodeCapacity({ type: 'api', tier: 'medium', replicas: 2 })).toBeCloseTo(1164);
  });
  it('M/M/1 상한', () => {
    expect(mm1Latency(5, 0.5)).toBe(10);
    expect(mm1Latency(5, 1)).toBe(10_000);
    expect(mm1Latency(5, 0.99999)).toBe(10_000);
  });
});

describe('전파·캐시', () => {
  it('CDN과 캐시가 오프로드한다', () => {
    const r = run();
    const api = r.peakTps * 0.4;
    expect(at(r, 'order-api').inflowTps).toBeCloseTo(api);
    // API 미스 + 워커가 DB에 직접 쓰는 양
    expect(at(r, 'order-db').inflowTps).toBeCloseTo(api * 0.2 + api);
  });
  it('캐시 Kill은 히트율 0% 스탬피드를 만들고 API는 생존한다', () => {
    const r = run(['product-cache']);
    expect(at(r, 'order-db').inflowTps).toBeCloseTo(r.peakTps * 0.4 * 2);
    expect(r.syncAlive).toBe(true);
    const { spec: s, workload: w } = PRESETS['url-shortener'];
    expect(at(run(['url-cache'], w, s), 'url-db').inflowTps).toBeCloseTo(peakTps(w));
    expect(at(run([], w, s), 'url-db').inflowTps).toBeCloseTo(peakTps(w) * 0.1);
  });
});

describe('Kill 연쇄', () => {
  it.each(['order-mq', 'order-worker'])('%s Kill 시 동기 API 생존 + 적체', (id) => {
    const r = run([id]);
    expect(r.syncAlive).toBe(true);
    expect(r.p95Ms).toBeLessThan(10_000);
    expect(r.backlogTps).toBeGreaterThan(0);
    expect(r.asyncLatencyMs).toBe(10_000);
  });
  it('DB Kill은 API까지 연쇄 장애', () => {
    const r = run(['order-db']);
    expect(r).toMatchObject({ syncAlive: false, availability: 0, p95Ms: 10_000 });
    expect(at(r, 'order-api').down).toBe(true);
  });
  it('client는 Kill할 수 없다', () => expect(run(['client']).syncAlive).toBe(true));
});

describe('SPOF·비용·진단', () => {
  it('단일 DB만 SPOF', () => expect(run().spofIds).toEqual(['order-db']));
  it.each(PRESET_IDS)('%s 기준 상태는 정상 범위', (id) => {
    const r = simulate(PRESETS[id].spec, PRESETS[id].workload);
    expect(r.maxUtilization).toBeLessThan(1);
    expect(r.availability).toBeGreaterThan(0.98);
    expect(r.p95Ms).toBeLessThan(200);
    expect(r.cost.total).toBeCloseTo(r.cost.compute + r.cost.storage + r.cost.egress);
  });
  it('과부하는 가용성을 낮추고 SATURATION으로 진단된다', () => {
    const w = { ...workload, dau: 20_000_000 };
    expect(run([], w).availability).toBeLessThan(0.5);
    expect(diagnose(spec, w).map((d) => d.code)).toContain('SATURATION');
  });
  it('진단 코드', () => {
    expect(diagnose(spec, workload).map((d) => d.code)).toEqual(['SPOF']);
    expect(diagnose(spec, workload, { killed: ['order-worker'] }).map((d) => d.code)).toContain('QUEUE_BACKLOG');
    expect(diagnose(spec, workload, { killed: ['order-db'] })[0]).toMatchObject({ code: 'SYNC_OUTAGE', nodeIds: ['order-db'] });
    expect(diagnose(spec, { ...workload, dau: 700_000 }).map((d) => d.code)).toContain('STAMPEDE_RISK');
    expect(diagnose(PRESETS['url-shortener'].spec, PRESETS['url-shortener'].workload).map((d) => d.code)).toEqual(['HEALTHY']);
  });
  it('async 순환이 있어도 전파가 끝난다', () => {
    const s = structuredClone(spec);
    s.edges.push({ id: 'loop', source: 'order-worker', target: 'order-mq', mode: 'async' });
    expect(run([], workload, s).peakTps).toBeCloseTo(run().peakTps);
  });
});

describe('DeltaReport', () => {
  it('DB 이중화는 개선', () => {
    const r = verifyPatch(spec, patch({ op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } }), workload);
    expect(r).toMatchObject({ ok: true, report: { verdict: 'improved', regressions: [], delta: { spofCount: -1 } } });
  });
  it('축소는 회귀 가드에 걸린다', () => {
    const r = verifyPatch(spec, patch({ op: 'update_node', nodeId: 'order-api', changes: { tier: 'small', replicas: 1 } }), workload);
    expect(r.ok && r.report.regressions.map((x) => x.code)).toEqual(['AVAILABILITY_DROP', 'P95_REGRESSION', 'SPOF_INCREASE']);
  });
});

describe('회귀 경계', () => {
  it.each([100, 110, 70, 76.1])('p95가 정확히 10%% 나빠지면 회귀 (%s)', (p95Ms) => {
    const before = { ...run(), p95Ms };
    expect(buildDeltaReport(before, { ...before, p95Ms: (p95Ms * 11) / 10 }).regressions.map((x) => x.code)).toEqual(['P95_REGRESSION']);
    expect(buildDeltaReport(before, { ...before, p95Ms: p95Ms * 1.09 }).regressions).toEqual([]);
  });
});

describe('CLI 브리지', () => {
  it('검증 실패를 결과로 돌려준다', () => {
    expect(handle({ op: 'validate', spec: {} })).toMatchObject({ ok: false });
    expect(handle({ op: 'bogus' })).toMatchObject({ ok: false });
    expect(handle({ op: 'json_schema' })).toMatchObject({ ok: true, spec: { type: 'object' } });
    expect(handle({ op: 'simulate', spec, workload })).toMatchObject({ ok: true, result: { syncAlive: true } });
  });
});
