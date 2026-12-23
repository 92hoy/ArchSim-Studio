// @vitest-environment jsdom
import { Position } from '@xyflow/react';
import { PRESET_IDS, PRESETS } from '@shared/dsl';
import { simulate } from '@shared/simulator';
import type { HarnessRun } from '@shared/api/contracts';
import { describe, expect, it } from 'vitest';
import { computeHarnessStepper } from '../lib/harnessStepper';
import {
  buildFlowGraph,
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_ZOOM,
  chooseLayoutDirection,
  computeDagreLayout,
  computeFitViewport,
  computeStableTranslateExtent,
  computeTranslateExtent,
  createFlowGraphBuilder,
  constrainViewportToNodes,
  countVisibleNodes,
  DAGRE_NODESEP_LR,
  DAGRE_NODESEP_TB,
  DAGRE_RANKSEP_LR,
  DAGRE_RANKSEP_TB,
  focusNodeInViewport,
  getFitViewInsets,
  getZoomTier,
  NODE_HEIGHT,
  NODE_WIDTH,
} from '../lib/layout';

describe('dagre layout, contextual zoom & per-frame viewport bounds', () => {
  it('enforces dagre ranksep >= 120 and nodesep >= 80 with zero node overlaps across all 3 presets in LR and TB', () => {
    expect(DAGRE_RANKSEP_LR).toBeGreaterThanOrEqual(120);
    expect(DAGRE_RANKSEP_TB).toBeGreaterThanOrEqual(120);
    expect(DAGRE_NODESEP_LR).toBeGreaterThanOrEqual(80);
    expect(DAGRE_NODESEP_TB).toBeGreaterThanOrEqual(80);

    for (const dir of ['LR', 'TB'] as const) {
      for (const id of PRESET_IDS) {
        const preset = PRESETS[id];
        const positions = computeDagreLayout(preset.spec, dir);

        expect(Object.keys(positions)).toHaveLength(preset.spec.nodes.length);
        for (const n of preset.spec.nodes) {
          const pos = positions[n.id];
          expect(pos).toBeDefined();
          expect(Number.isFinite(pos!.x)).toBe(true);
          expect(Number.isFinite(pos!.y)).toBe(true);
        }

        // Pairwise AABB overlap check between every pair of nodes
        const nodes = preset.spec.nodes;
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            const a = positions[nodes[i]!.id]!;
            const b = positions[nodes[j]!.id]!;
            const overlapX = Math.min(a.x + NODE_WIDTH, b.x + NODE_WIDTH) - Math.max(a.x, b.x);
            const overlapY = Math.min(a.y + NODE_HEIGHT, b.y + NODE_HEIGHT) - Math.max(a.y, b.y);
            expect(overlapX > 0 && overlapY > 0).toBe(false);
          }
        }

        const clientNode = preset.spec.nodes.find((n) => n.type === 'client')!;
        const dbNode = preset.spec.nodes.find((n) => n.type === 'db')!;
        if (dir === 'LR') {
          expect(positions[clientNode.id]!.x).toBeLessThan(positions[dbNode.id]!.x);
        } else {
          expect(positions[clientNode.id]!.y).toBeLessThan(positions[dbNode.id]!.y);
        }
      }
    }
  });

  it('styles sync edges as solid, async edges as dashed+animated, and highlights critical path', () => {
    const preset = PRESETS['commerce-500k'];
    const simResult = simulate(preset.spec, preset.workload);
    const positions = computeDagreLayout(preset.spec, 'LR');

    const { nodes, edges } = buildFlowGraph({
      spec: preset.spec,
      simResult,
      positions,
      selectedNodeId: null,
      direction: 'LR',
      onToggleKill: () => {},
      onSelect: () => {},
    });

    expect(nodes).toHaveLength(preset.spec.nodes.length);
    expect(edges).toHaveLength(preset.spec.edges.length);

    const asyncEdge = edges.find((e) => e.id === 'order-api-order-mq')!;
    expect(asyncEdge.animated).toBe(true);
    expect(asyncEdge.style?.strokeDasharray).toBe('6 4');
    expect(asyncEdge.label).toBe('async');

    const syncCriticalEdge = edges.find((e) => e.id === 'client-cdn')!;
    expect(syncCriticalEdge.animated).toBe(false);
    expect(syncCriticalEdge.style?.strokeDasharray).toBeUndefined();
    expect(syncCriticalEdge.style?.strokeWidth).toBe(3);
    expect((syncCriticalEdge.data as { isCritical: boolean }).isCritical).toBe(true);
  });

  it('marks broken sync edges and cascade-down nodes when a critical DB node is killed', () => {
    const preset = PRESETS['commerce-500k'];
    const simResult = simulate(preset.spec, preset.workload, { killed: ['order-db'] });
    const positions = computeDagreLayout(preset.spec, 'LR');

    const { nodes, edges } = buildFlowGraph({
      spec: preset.spec,
      simResult,
      positions,
      selectedNodeId: null,
      direction: 'LR',
      onToggleKill: () => {},
      onSelect: () => {},
    });

    const dbNode = nodes.find((n) => n.id === 'order-db')!;
    const apiNode = nodes.find((n) => n.id === 'order-api')!;
    expect(dbNode.data.metrics.killed).toBe(true);
    expect(apiNode.data.metrics.killed).toBe(false);
    expect(apiNode.data.metrics.down).toBe(true);

    const brokenEdge = edges.find((e) => e.id === 'order-api-order-db')!;
    expect((brokenEdge.data as { broken: boolean }).broken).toBe(true);
  });

  it('picks TB layout for narrow/tall canvases and LR for wide desktop canvases', () => {
    expect(chooseLayoutDirection(360, 515)).toBe('TB');
    expect(chooseLayoutDirection(390, 615)).toBe('TB');
    expect(chooseLayoutDirection(768, 830)).toBe('TB');
    expect(chooseLayoutDirection(1024, 610)).toBe('LR');
    expect(chooseLayoutDirection(1440, 742)).toBe('LR');
  });

  it('computes TB layout with Top/Bottom handles and padded translateExtent', () => {
    const preset = PRESETS['commerce-500k'];
    const positions = computeDagreLayout(preset.spec, 'TB');
    const [[tx0, ty0], [tx1, ty1]] = computeTranslateExtent(positions);

    for (const p of Object.values(positions)) {
      expect(tx0).toBeLessThan(p.x);
      expect(ty0).toBeLessThan(p.y);
      expect(tx1).toBeGreaterThan(p.x + NODE_WIDTH);
      expect(ty1).toBeGreaterThan(p.y + NODE_HEIGHT);
    }

    const { nodes } = buildFlowGraph({
      spec: preset.spec,
      simResult: simulate(preset.spec, preset.workload),
      positions,
      selectedNodeId: null,
      direction: 'TB',
      onToggleKill: () => {},
      onSelect: () => {},
    });
    expect(nodes[0]!.sourcePosition).toBe(Position.Bottom);
    expect(nodes[0]!.targetPosition).toBe(Position.Top);
  });

  it('fits ALL nodes for all 3 presets across all 6 target canvas sizes with readable label >= 11px and tap height >= 32px', () => {
    const canvases = [
      { name: '1440x900', w: 1440, h: 742, dir: 'LR' as const },
      { name: '1024x768', w: 1024, h: 610, dir: 'LR' as const },
      { name: '820x1180', w: 820, h: 985, dir: 'TB' as const },
      { name: '768x1024', w: 768, h: 829, dir: 'TB' as const },
      { name: '390x844', w: 390, h: 610, dir: 'TB' as const },
      { name: '360x740', w: 360, h: 515, dir: 'TB' as const },
    ];
    const fontForTier = { 'compact-lg': 32, 'compact-md': 24, detailed: 14 } as const;

    for (const c of canvases) {
      for (const presetId of PRESET_IDS) {
        const spec = PRESETS[presetId].spec;
        const positions = computeDagreLayout(spec, c.dir);
        const vp = computeFitViewport({ positions, canvasWidth: c.w, canvasHeight: c.h });
        expect(vp.zoom).toBeGreaterThanOrEqual(CANVAS_MIN_ZOOM);
        expect(vp.zoom).toBeLessThanOrEqual(CANVAS_MAX_ZOOM);

        // Every single node must be fully inside [0..w] x [0..h]
        for (const p of Object.values(positions)) {
          const left = p.x * vp.zoom + vp.x;
          const right = (p.x + NODE_WIDTH) * vp.zoom + vp.x;
          const top = p.y * vp.zoom + vp.y;
          const bottom = (p.y + NODE_HEIGHT) * vp.zoom + vp.y;
          expect(left).toBeGreaterThanOrEqual(0);
          expect(right).toBeLessThanOrEqual(c.w + 1);
          expect(top).toBeGreaterThanOrEqual(0);
          expect(bottom).toBeLessThanOrEqual(c.h + 1);
        }

        const tier = getZoomTier(vp.zoom);
        expect(fontForTier[tier] * vp.zoom).toBeGreaterThanOrEqual(11);
        expect(NODE_HEIGHT * vp.zoom).toBeGreaterThanOrEqual(32);
      }
    }
  });

  it('per-frame constrainViewportToNodes guarantees >= 1 node (>=20x20px) across all 6 sizes, 3 zooms, 8 directions, and empty strips beside 1-column ranks', () => {
    const canvases = [
      { w: 1440, h: 742, dir: 'LR' as const },
      { w: 1024, h: 610, dir: 'LR' as const },
      { w: 820, h: 985, dir: 'TB' as const },
      { w: 768, h: 829, dir: 'TB' as const },
      { w: 390, h: 610, dir: 'TB' as const },
      { w: 360, h: 515, dir: 'TB' as const },
    ];
    const dirs8 = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [-1, 1], [1, -1], [-1, -1],
    ] as const;

    for (const c of canvases) {
      for (const presetId of PRESET_IDS) {
        const positions = computeDagreLayout(PRESETS[presetId].spec, c.dir);
        const fitVp = computeFitViewport({ positions, canvasWidth: c.w, canvasHeight: c.h });
        const zooms = [CANVAS_MIN_ZOOM, fitVp.zoom, CANVAS_MAX_ZOOM];

        for (const zoom of zooms) {
          // Simulate frame-by-frame continuous drag along all 8 directions including empty strips
          for (const [dx, dy] of dirs8) {
            for (let step = 1; step <= 20; step++) {
              const candidate = {
                x: fitVp.x + dx * step * 180,
                y: fitVp.y + dy * step * 180,
                zoom,
              };
              const constrained = constrainViewportToNodes(candidate, positions, c.w, c.h);
              expect(countVisibleNodes(constrained, positions, c.w, c.h, 20)).toBeGreaterThanOrEqual(1);
            }
          }

          // Specifically probe empty left/right outer strips beside 1-column top rank at maxZoom
          const clientPos = positions['client']!;
          for (const offsetX of [-600, -350, 350, 600]) {
            const candidate = {
              x: -clientPos.x * zoom + offsetX,
              y: -clientPos.y * zoom,
              zoom,
            };
            const constrained = constrainViewportToNodes(candidate, positions, c.w, c.h);
            expect(countVisibleNodes(constrained, positions, c.w, c.h, 20)).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }
  });

  it('refocuses a selected node back inside the canvas when opening a docked drawer narrows canvas width', () => {
    const positions = computeDagreLayout(PRESETS['commerce-500k'].spec, 'LR');
    const wideFit = computeFitViewport({ positions, canvasWidth: 1440, canvasHeight: 742 });
    const dbPos = positions['order-db']!;

    // Narrow canvas from 1440 -> 660 (e.g., 1024px desktop with docked drawer)
    const narrowedW = 660;
    const narrowedH = 610;
    const focused = focusNodeInViewport({
      viewport: wideFit,
      nodePosition: dbPos,
      positions,
      canvasWidth: narrowedW,
      canvasHeight: narrowedH,
    });
    const insets = getFitViewInsets(narrowedW, narrowedH);

    const left = dbPos.x * focused.zoom + focused.x;
    const right = (dbPos.x + NODE_WIDTH) * focused.zoom + focused.x;
    const top = dbPos.y * focused.zoom + focused.y;
    const bottom = (dbPos.y + NODE_HEIGHT) * focused.zoom + focused.y;

    expect(left).toBeGreaterThanOrEqual(insets.left - 1);
    expect(right).toBeLessThanOrEqual(narrowedW - insets.right + 1);
    expect(top).toBeGreaterThanOrEqual(insets.top - 1);
    expect(bottom).toBeLessThanOrEqual(narrowedH - insets.bottom + 1);
  });
});

describe('harness 4-stage stepper semantics', () => {
  const baseRun = {
    id: 'run_1',
    attempt: 0,
    spec: PRESETS['commerce-500k'].spec,
    workload: PRESETS['commerce-500k'].workload,
    killed: [],
    diagnoses: [],
    sources: [],
    patch: null,
    delta: null,
    resultSpec: null,
    failureReason: null,
    steps: [],
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
  } satisfies Omit<HarnessRun, 'state'>;

  it('never marks incomplete steps as done across all harness states', () => {
    const idle = computeHarnessStepper(null, null);
    expect(idle.map((s) => s.status)).toEqual(['pending', 'pending', 'pending', 'pending']);

    const starting = computeHarnessStepper(null, 'starting');
    expect(starting.map((s) => s.status)).toEqual(['active', 'pending', 'pending', 'pending']);

    const awaiting = computeHarnessStepper({ ...baseRun, state: 'AWAITING_APPROVAL' }, null);
    expect(awaiting.map((s) => s.status)).toEqual(['done', 'done', 'active', 'pending']);

    const failedAtRag = computeHarnessStepper(
      {
        ...baseRun,
        state: 'FAILED_SAFE',
        steps: [
          { attempt: 0, state: 'DIAGNOSING', detail: 'd', createdAt: '2026-12-23T00:00:00Z' },
          { attempt: 0, state: 'ANALYZING_RAG', detail: 'r', createdAt: '2026-12-23T00:00:01Z' },
          { attempt: 0, state: 'FAILED_SAFE', detail: 'f', createdAt: '2026-12-23T00:00:02Z' },
        ],
      },
      null,
    );
    expect(failedAtRag.map((s) => s.status)).toEqual(['done', 'failed', 'pending', 'pending']);

    const failedOnReject = computeHarnessStepper(
      {
        ...baseRun,
        state: 'FAILED_SAFE',
        steps: [
          { attempt: 0, state: 'DIAGNOSING', detail: 'd', createdAt: '2026-12-23T00:00:00Z' },
          { attempt: 0, state: 'ANALYZING_RAG', detail: 'r', createdAt: '2026-12-23T00:00:01Z' },
          { attempt: 0, state: 'AWAITING_APPROVAL', detail: 'a', createdAt: '2026-12-23T00:00:02Z' },
          { attempt: 0, state: 'FAILED_SAFE', detail: 'rej', createdAt: '2026-12-23T00:00:03Z' },
        ],
      },
      null,
    );
    expect(failedOnReject.map((s) => s.status)).toEqual(['done', 'done', 'failed', 'pending']);

    const verified = computeHarnessStepper({ ...baseRun, state: 'VERIFIED' }, null);
    expect(verified.map((s) => s.status)).toEqual(['done', 'done', 'done', 'done']);
  });
});

describe('drag stability', () => {
  const spec = PRESETS[PRESET_IDS[0]!].spec;
  const simResult = simulate(spec, PRESETS[PRESET_IDS[0]!].workload, { killed: [] });
  const positions = computeDagreLayout(spec, 'LR');
  const noop = () => {};
  const base = { spec, simResult, positions, selectedNodeId: null, direction: 'LR' as const, onToggleKill: noop, onSelect: noop };

  it('always declares measured size so React Flow never hides a node mid-drag', () => {
    for (const n of buildFlowGraph(base).nodes) {
      expect(n.measured).toEqual({ width: NODE_WIDTH, height: NODE_HEIGHT });
    }
  });

  it('replaces only the dragged node object and keeps edges identical', () => {
    const build = createFlowGraphBuilder();
    const first = build(base);
    const id = spec.nodes[2]!.id;
    const p = positions[id]!;
    const next = build({ ...base, positions: { ...positions, [id]: { x: p.x + 5, y: p.y + 5 } } });
    expect(next.edges).toBe(first.edges);
    next.nodes.forEach((n, i) => {
      if (n.id === id) expect(n.position).toEqual({ x: p.x + 5, y: p.y + 5 });
      else expect(n).toBe(first.nodes[i]);
    });
  });

  it('matches a full rebuild after a large move and after a selection change', () => {
    const build = createFlowGraphBuilder();
    build(base);
    const id = spec.nodes[2]!.id;
    const moved = { ...base, positions: { ...positions, [id]: { x: 4000, y: 4000 } } };
    expect(build(moved)).toEqual(buildFlowGraph(moved));
    const selected = { ...moved, selectedNodeId: id };
    expect(build(selected)).toEqual(buildFlowGraph(selected));
  });

  it('keeps the current view inside the pan extent so a drag cannot hop at its first frame', () => {
    const vp = { x: 137, y: -42, zoom: 0.6 };
    const [[x0, y0], [x1, y1]] = computeStableTranslateExtent(positions, vp, 1000, 700);
    expect(x0).toBeLessThanOrEqual(-vp.x / vp.zoom);
    expect(y0).toBeLessThanOrEqual(-vp.y / vp.zoom);
    expect(x1).toBeGreaterThanOrEqual((1000 - vp.x) / vp.zoom);
    expect(y1).toBeGreaterThanOrEqual((700 - vp.y) / vp.zoom);
  });
});
