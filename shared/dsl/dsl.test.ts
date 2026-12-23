import { describe, expect, it, vi } from 'vitest';
import { type ArchPatch, type ArchSpec, applyPatch, KRR_PULSE_URL, PRESET_IDS, PRESETS, parseArchitecture, withSelfCorrection } from './index';

const base = () => structuredClone(PRESETS['commerce-500k'].spec);
const codes = (spec: unknown) => {
  const r = parseArchitecture(spec);
  return r.ok ? [] : [...new Set(r.issues.map((i) => i.code))];
};
const mutate = (fn: (s: ArchSpec) => void) => {
  const s = base();
  fn(s);
  return codes(s);
};
const patch = (...ops: ArchPatch['ops']): ArchPatch => ({ title: 't', rationale: 'r', ops });

describe('presets', () => {
  it.each(PRESET_IDS)('%s 유효', (id) => expect(codes(PRESETS[id].spec)).toEqual([]));
});

describe('schema', () => {
  it('LLM이 만든 수치 필드를 거부한다', () => {
    const s = base();
    expect(codes({ ...s, nodes: [{ ...s.nodes[0], latencyMs: 3 }, ...s.nodes.slice(1)] })).toEqual(['SCHEMA_ERROR']);
  });
  it.each([0, 21, 1.5])('replicas %s 거부', (r) => expect(mutate((s) => void (s.nodes[3]!.replicas = r))).toEqual(['SCHEMA_ERROR']));
  it('KRR Pulse 링크를 주입하고 다른 URL은 거부한다', () => {
    const s = base();
    const i = s.nodes.findIndex((n) => n.type === 'mq');
    const withMeta = (meta: unknown) => parseArchitecture({ ...s, nodes: s.nodes.map((n, j) => (j === i ? { ...n, meta } : n)) });
    const r = withMeta({ engine: 'rabbitmq' });
    expect(r.ok && r.spec.nodes[i]).toMatchObject({ meta: { drilldownUrl: KRR_PULSE_URL } });
    expect(withMeta({ engine: 'rabbitmq', drilldownUrl: 'https://evil.example' }).ok).toBe(false);
  });
});

describe('7대 불변식', () => {
  it('DUP_ID', () => expect(mutate((s) => void s.nodes.push({ ...s.nodes[3]! }))).toContain('DUP_ID'));
  it('DUP_ID(엣지)', () => expect(mutate((s) => void s.edges.push({ ...s.edges[0]! }))).toContain('DUP_ID'));
  it('DANGLING_EDGE', () => expect(mutate((s) => void s.edges.push({ id: 'x', source: 'lb', target: 'ghost', mode: 'sync' }))).toContain('DANGLING_EDGE'));
  it('NO_CLIENT_ENTRY', () => expect(mutate((s) => void (s.edges = s.edges.filter((e) => e.source !== 'client')))).toContain('NO_CLIENT_ENTRY'));
  it('ISOLATED_NODE', () => expect(mutate((s) => void s.nodes.push({ id: 'lonely', type: 'db', label: 'x', tier: 'small', replicas: 1 }))).toEqual(['ISOLATED_NODE']));
  it('SYNC_CYCLE', () =>
    expect(
      mutate((s) => {
        s.nodes.push({ id: 'api2', type: 'api', label: 'x', tier: 'small', replicas: 1 });
        s.edges.push({ id: 'c1', source: 'order-api', target: 'api2', mode: 'sync' }, { id: 'c2', source: 'api2', target: 'order-api', mode: 'sync' });
      }),
    ).toEqual(['SYNC_CYCLE']));
  it('FORBIDDEN_DIRECT_LINK', () => expect(mutate((s) => void s.edges.push({ id: 'x', source: 'client', target: 'order-db', mode: 'sync' }))).toEqual(['FORBIDDEN_DIRECT_LINK']));
  it('MQ_MODE_MISMATCH', () => {
    expect(mutate((s) => void (s.edges.find((e) => e.target === 'order-mq')!.mode = 'sync'))).toEqual(['MQ_MODE_MISMATCH']);
    expect(mutate((s) => void (s.edges.find((e) => e.target === 'order-db')!.mode = 'async'))).toEqual(['MQ_MODE_MISMATCH']);
  });
});

describe('applyPatch', () => {
  it('원본을 바꾸지 않는다', () => {
    const s = base();
    const r = applyPatch(s, patch({ op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } }, { op: 'update_node', nodeId: 'order-mq', changes: { mqEngine: 'rabbitmq' } }));
    expect(s).toEqual(base());
    expect(r.ok && r.spec.nodes.find((n) => n.id === 'order-db')!.replicas).toBe(2);
    expect(r.ok && r.spec.nodes.find((n) => n.id === 'order-mq')).toMatchObject({ meta: { engine: 'rabbitmq' } });
  });
  it('노드 제거 시 연결 엣지도 제거한다', () => {
    const r = applyPatch(base(), patch({ op: 'remove_node', nodeId: 'product-cache' }));
    expect(r.ok && r.spec.edges.some((e) => e.target === 'product-cache')).toBe(false);
  });
  it('불변식을 깨거나 없는 대상을 가리키면 거부한다', () => {
    expect(applyPatch(base(), patch({ op: 'remove_node', nodeId: 'lb' })).ok).toBe(false);
    expect(applyPatch(base(), patch({ op: 'remove_edge', edgeId: 'nope' }))).toMatchObject({ ok: false, issues: [{ code: 'PATCH_ERROR' }] });
  });
});

describe('withSelfCorrection', () => {
  const check = (raw: unknown) => {
    const r = parseArchitecture(raw);
    return r.ok ? { ok: true as const, value: r.spec } : r;
  };
  it('이슈를 피드백으로 넘겨 교정한다', async () => {
    const gen = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce(base());
    expect(await withSelfCorrection(gen, check)).toMatchObject({ ok: true, corrections: 1 });
    expect(gen.mock.calls[1]![0][0].code).toBe('SCHEMA_ERROR');
  });
  it('교정 2회 후 실패로 닫는다', async () => {
    const gen = vi.fn().mockResolvedValue({});
    expect(await withSelfCorrection(gen, check)).toMatchObject({ ok: false, corrections: 2 });
    expect(gen).toHaveBeenCalledTimes(3);
  });
});
