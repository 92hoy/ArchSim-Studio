import { type ArchEdge, type ArchNode, type ArchSpec, type NodeType, parseArchitecture, PRESET_IDS, PRESETS } from '@shared/dsl';
import { describe, expect, it } from 'vitest';
import { makeEdge, makeNode } from '../lib/edit';
import { CARD_H, CARD_W, clampToLane, computeLaneLayout, keepPositions, laneIndexOf, type Point, routeEdge, roundedPath } from '../lib/lanes';

/** 부품 40개를 넣은 설계도. 칸마다 여러 개가 쌓이고, 칸을 건너뛰는 선과 되돌아가는 선이 섞인다. */
function big(): ArchSpec {
  const counts: [NodeType, number][] = [['client', 1], ['cdn', 1], ['lb', 2], ['api', 12], ['cache', 6], ['mq', 4], ['worker', 7], ['db', 5], ['storage', 2]];
  let spec: ArchSpec = { version: '1.0', name: 'big', nodes: [], edges: [] };
  const by: Partial<Record<NodeType, ArchNode[]>> = {};
  for (const [type, n] of counts) for (let i = 0; i < n; i++) {
    const node = makeNode(spec, type, `${type} ${i}`);
    spec = { ...spec, nodes: [...spec.nodes, node] };
    (by[type] ??= []).push(node);
  }
  const add = (a: ArchNode, b: ArchNode) => {
    const edge: ArchEdge = makeEdge(spec, a, b);
    spec = { ...spec, edges: [...spec.edges, edge] };
  };
  const at = (t: NodeType, i: number) => by[t]![i % by[t]!.length]!;
  add(at('client', 0), at('cdn', 0));
  add(at('cdn', 0), at('lb', 0));
  add(at('client', 0), at('lb', 1));
  by.api!.forEach((a, i) => {
    add(at('lb', i), a);
    add(a, at('cache', i));
    add(a, at('db', i));
    if (i % 2) add(a, at('mq', (i - 1) / 2));
    if (i % 5 === 0) add(a, at('storage', i));
  });
  by.mq!.forEach((q, i) => { add(q, at('worker', i)); add(q, at('worker', i + 4)); });
  by.worker!.forEach((w, i) => { add(w, at('db', i)); if (i === 2) add(w, at('cache', 1)); });
  return spec;
}

const specs = [...PRESET_IDS.map((id) => [id, PRESETS[id].spec] as const), ['40개', big()] as const];

describe('lanes', () => {
  it('uses a valid 40-node spec for the stress case', () => {
    expect(big().nodes).toHaveLength(40);
    expect(parseArchitecture(big())).toMatchObject({ ok: true });
  });

  for (const dir of ['LR', 'TB'] as const) {
    it.each(specs)(`${dir} %s: no overlap, 40px gaps, own lane, same result twice`, (_name, spec) => {
      const layout = computeLaneLayout(spec, dir);
      expect(computeLaneLayout(structuredClone(spec), dir)).toEqual(layout);
      const ps = spec.nodes.map((n) => ({ n, p: layout.positions[n.id]! }));
      ps.forEach(({ n, p }, i) => {
        const lane = layout.lanes[laneIndexOf(n.type)]!;
        const [v, size] = dir === 'LR' ? [p.x, CARD_W] : [p.y, CARD_H];
        expect(v).toBeGreaterThanOrEqual(lane.start);
        expect(v + size).toBeLessThanOrEqual(lane.start + lane.size);
        expect(p.x + CARD_W).toBeLessThanOrEqual(layout.width);
        expect(p.y + CARD_H).toBeLessThanOrEqual(layout.height);
        for (const { p: q } of ps.slice(i + 1)) {
          const gapX = Math.max(p.x, q.x) - Math.min(p.x, q.x) - CARD_W;
          const gapY = Math.max(p.y, q.y) - Math.min(p.y, q.y) - CARD_H;
          expect(gapX >= 40 || gapY >= 40).toBe(true);
          if (gapY < 0) expect(gapX).toBeGreaterThanOrEqual(40);
        }
      });
    });

    it.each(specs)(`${dir} %s: no wire passes through a card`, (_name, spec) => {
      const layout = computeLaneLayout(spec, dir);
      for (const e of spec.edges) {
        const { points } = routeEdge(layout, layout.positions, spec, e);
        expect(points.length).toBeGreaterThan(1);
        for (const n of spec.nodes) {
          if (n.id === e.source || n.id === e.target) continue;
          const c = layout.positions[n.id]!;
          for (let i = 1; i < points.length; i++) {
            const [a, b] = [points[i - 1]!, points[i]!];
            const through = Math.max(a.x, b.x) > c.x + 1 && Math.min(a.x, b.x) < c.x + CARD_W - 1 && Math.max(a.y, b.y) > c.y + 1 && Math.min(a.y, b.y) < c.y + CARD_H - 1;
            expect(through, `${e.id} × ${n.id}`).toBe(false);
          }
        }
      }
    });
  }

  it('places the commerce preset like the reference design', () => {
    const { positions } = computeLaneLayout(PRESETS['commerce-500k'].spec, 'LR');
    expect(positions).toEqual({
      client: { x: 25, y: 96 }, cdn: { x: 25, y: 212 }, lb: { x: 25, y: 328 }, 'order-api': { x: 243, y: 328 },
      'product-cache': { x: 461, y: 212 }, 'order-mq': { x: 461, y: 444 }, 'order-worker': { x: 679, y: 444 }, 'order-db': { x: 897, y: 328 },
    });
    // 세로 배치: 진입 셋이 나란하고, 처리와 데이터는 가운데, 캐시는 왼쪽, 큐와 작업은 오른쪽
    const tb = computeLaneLayout(PRESETS['commerce-500k'].spec, 'TB').positions;
    const col = (id: string) => (tb[id]!.x - tb.client!.x) / (CARD_W + 40);
    expect(['client', 'cdn', 'lb', 'order-api', 'product-cache', 'order-mq', 'order-worker', 'order-db'].map(col)).toEqual([0, 1, 2, 1, 0, 2, 2, 1]);
  });

  it('folds an empty lane', () => {
    const { lanes } = computeLaneLayout(PRESETS['url-shortener'].spec, 'LR');
    expect(lanes.map((l) => l.empty)).toEqual([false, false, false, true, false]);
    expect(lanes[3]!.size).toBeLessThan(lanes[0]!.size / 2);
  });

  it('keeps a dragged card inside its lane', () => {
    const layout = computeLaneLayout(PRESETS['commerce-500k'].spec, 'LR');
    const lane = layout.lanes[4]!;
    for (const p of [{ x: -999, y: -999 }, { x: 9999, y: 9999 }] satisfies Point[]) {
      const q = clampToLane(layout, 'db', p);
      expect(q.x).toBeGreaterThanOrEqual(lane.start);
      expect(q.x + CARD_W).toBeLessThanOrEqual(lane.start + lane.size);
    }
  });

  it('keeps moved cards after an edit, and lays out again when a lane appears', () => {
    const spec = PRESETS['url-shortener'].spec;
    const moved = { ...computeLaneLayout(spec, 'LR').positions, 'url-db': { x: 700, y: 500 } };
    const edited = { ...spec, nodes: spec.nodes.map((n) => ({ ...n, replicas: 3 })) } as ArchSpec;
    expect(keepPositions(moved, spec, edited, 'LR')).toEqual(moved);
    const added = { ...spec, nodes: [...spec.nodes, makeNode(spec, 'worker', '워커')] };
    expect(keepPositions(moved, spec, added, 'LR')).toEqual(computeLaneLayout(added, 'LR').positions);
  });

  it('rounds corners without leaving the end points', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 60 }])).toBe('M0 0L40 0Q50 0 50 10L50 60');
  });
});
