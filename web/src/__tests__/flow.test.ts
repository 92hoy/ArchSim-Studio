import { PRESETS } from '@shared/dsl';
import { answerExperiment, buildExperiments, simulate } from '@shared/simulator';
import { describe, expect, it } from 'vitest';
import { BEAM_NODE_LIMIT, edgeFlows, flowSeconds, hopsFrom, neighborsOf, nodeStatus } from '../lib/flow';
import { previewExperiment } from '../lib/preview';

const { spec, workload } = PRESETS['commerce-500k'];
const flows = (opts: { dau?: number; killed?: string[] } = {}) => {
  const result = simulate(spec, { ...workload, dau: opts.dau ?? workload.dau }, { killed: opts.killed ?? [] });
  return new Map(edgeFlows(spec, result).map((f) => [f.id, f]));
};

describe('flow', () => {
  it('tells sync, async and the slowest path apart', () => {
    const f = flows();
    expect(f.get('order-api-order-mq')).toMatchObject({ kind: 'async', state: 'flow', critical: false });
    expect(f.get('client-cdn')).toMatchObject({ kind: 'sync', state: 'flow', critical: true });
    expect(f.get('order-api-order-db')).toMatchObject({ kind: 'sync', critical: true });
    expect(f.get('order-api-product-cache')).toMatchObject({ kind: 'sync', critical: false });
  });

  it('marks wires into an overloaded part as jammed', () => {
    const f = flows({ dau: workload.dau * 10 });
    expect(f.get('order-api-order-db')!.state).toBe('jam');
    expect(f.get('client-cdn')!.state).toBe('flow');
  });

  it('marks wires at a dead part as cut and drops the slowest path', () => {
    const f = flows({ killed: ['order-db'] });
    expect(f.get('order-api-order-db')).toMatchObject({ state: 'cut', critical: false });
    expect(f.get('order-worker-order-db')!.state).toBe('cut');
    expect([...f.values()].some((x) => x.critical)).toBe(false);
  });

  it('runs faster with more traffic and slower when jammed', () => {
    const base = { kind: 'sync', state: 'flow', tps: 20 } as const;
    expect(flowSeconds({ ...base, tps: 200 }, 400)).toBeLessThan(flowSeconds(base, 400));
    expect(flowSeconds({ ...base, state: 'jam' }, 400)).toBeGreaterThan(flowSeconds(base, 400));
  });

  it('limits beams to the slowest path and the selected part above 20 nodes', () => {
    const nodes = Array.from({ length: BEAM_NODE_LIMIT }, (_, i) => ({ id: `s${i}`, type: 'storage' as const, label: `저장소 ${i}`, tier: 'managed' as const, replicas: 1 }));
    const edges = nodes.map((n) => ({ id: `e-${n.id}`, source: 'order-api', target: n.id, mode: 'sync' as const }));
    const large = { ...spec, nodes: [...spec.nodes, ...nodes], edges: [...spec.edges, ...edges] };
    const result = simulate(large, workload);
    const lit = (sel: string | null) => edgeFlows(large, result, sel).filter((f) => f.beam);
    expect(lit(null).every((f) => f.critical)).toBe(true);
    const extra = result.criticalPath.includes('s3') ? 's4' : 's3';
    expect(lit(extra).map((f) => f.id)).toContain(`e-${extra}`);
  });

  it('names node states and spreads from the origin one hop at a time', () => {
    expect(nodeStatus({ killed: true, down: true, utilization: 0 })).toBe('off');
    expect(nodeStatus({ killed: false, down: true, utilization: 0 })).toBe('down');
    expect(nodeStatus({ killed: false, down: false, utilization: 1 })).toBe('hot');
    expect(nodeStatus({ killed: false, down: false, utilization: 0.7 })).toBe('warm');
    expect(hopsFrom(spec, ['order-db'])).toMatchObject({ 'order-db': 0, 'order-api': 1, 'order-worker': 1, lb: 2, client: 4 });
    expect([...neighborsOf(spec, 'order-mq')].sort()).toEqual(['order-api', 'order-mq', 'order-worker']);
  });

  it('previews exactly what the question answers when pressed', () => {
    const shorts = buildExperiments(spec, workload).map((e) => {
      const p = previewExperiment(spec, e);
      expect(p.answer).toEqual(answerExperiment(spec, simulate(spec, e.workload, { killed: e.killed })));
      return p.short;
    });
    expect(shorts).toEqual(['77%', '463%', '멈춤', '밀림', '108만 명']);
  });
});
