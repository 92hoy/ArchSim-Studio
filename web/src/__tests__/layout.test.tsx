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
  clampViewportForVisibility,
  computeDagreLayout,
  computeTranslateExtent,
  countVisibleNodes,
  DAGRE_NODESEP_LR,
  DAGRE_NODESEP_TB,
  DAGRE_RANKSEP_LR,
  DAGRE_RANKSEP_TB,
  NODE_HEIGHT,
  NODE_WIDTH,
} from '../lib/layout';

describe('dagre layout, translateExtent & visibility guard', () => {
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
    expect(chooseLayoutDirection(360, 480)).toBe('TB');
    expect(chooseLayoutDirection(390, 560)).toBe('TB');
    expect(chooseLayoutDirection(768, 840)).toBe('TB');
    expect(chooseLayoutDirection(1024, 620)).toBe('LR');
    expect(chooseLayoutDirection(1440, 740)).toBe('LR');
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

  it('guarantees >= 1 visible node after extreme panning at min, default, and max zoom across screen sizes', () => {
    const preset = PRESETS['commerce-500k'];
    const screens = [
      { w: 1440, h: 740, dir: 'LR' as const },
      { w: 1024, h: 616, dir: 'LR' as const },
      { w: 768, h: 830, dir: 'TB' as const },
      { w: 360, h: 460, dir: 'TB' as const },
    ];
    const zooms = [CANVAS_MIN_ZOOM, 0.85, CANVAS_MAX_ZOOM];

    for (const s of screens) {
      const positions = computeDagreLayout(preset.spec, s.dir);
      for (const zoom of zooms) {
        const extremeViewports = [
          { x: -10000, y: 0, zoom },
          { x: 10000, y: 0, zoom },
          { x: 0, y: -10000, zoom },
          { x: 0, y: 10000, zoom },
          { x: -10000, y: -10000, zoom },
          { x: 10000, y: 10000, zoom },
        ];
        for (const vp of extremeViewports) {
          const clamped = clampViewportForVisibility(vp, positions, s.w, s.h) ?? vp;
          const visible = countVisibleNodes(clamped, positions, s.w, s.h, 16);
          expect(visible).toBeGreaterThanOrEqual(1);
        }
      }
    }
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
