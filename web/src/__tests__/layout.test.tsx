// @vitest-environment jsdom
import { PRESET_IDS, PRESETS } from '@shared/dsl';
import { simulate } from '@shared/simulator';
import { describe, expect, it } from 'vitest';
import { buildFlowGraph, computeDagreLayout } from '../lib/layout';

describe('dagre layout & flow graph mapping', () => {
  it('computes left-to-right (LR) positions for all 3 presets', () => {
    for (const id of PRESET_IDS) {
      const preset = PRESETS[id];
      const positions = computeDagreLayout(preset.spec);

      expect(Object.keys(positions)).toHaveLength(preset.spec.nodes.length);
      for (const n of preset.spec.nodes) {
        const pos = positions[n.id];
        expect(pos).toBeDefined();
        expect(Number.isFinite(pos!.x)).toBe(true);
        expect(Number.isFinite(pos!.y)).toBe(true);
      }

      const clientNode = preset.spec.nodes.find((n) => n.type === 'client')!;
      const dbNode = preset.spec.nodes.find((n) => n.type === 'db')!;
      expect(positions[clientNode.id]!.x).toBeLessThan(positions[dbNode.id]!.x);
    }
  });

  it('styles sync edges as solid, async edges as dashed+animated, and highlights critical path', () => {
    const preset = PRESETS['commerce-500k'];
    const simResult = simulate(preset.spec, preset.workload);
    const positions = computeDagreLayout(preset.spec);

    const { nodes, edges } = buildFlowGraph({
      spec: preset.spec,
      simResult,
      positions,
      selectedNodeId: null,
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
    const positions = computeDagreLayout(preset.spec);

    const { nodes, edges } = buildFlowGraph({
      spec: preset.spec,
      simResult,
      positions,
      selectedNodeId: null,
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
});
