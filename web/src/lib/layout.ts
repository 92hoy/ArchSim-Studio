import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import { MarkerType, Position } from '@xyflow/react';
import type { ArchNode, ArchSpec, NodeType } from '@shared/dsl';
import type { NodeMetrics, SimResult } from '@shared/simulator';

export type LayoutDirection = 'LR' | 'TB';

export const NODE_WIDTH = 248;
export const NODE_HEIGHT = 158;
export const READABLE_MIN_ZOOM = 1;

export interface NodeVisualStyle {
  accentHex: string;
  badgeClass: string;
  borderClass: string;
  iconBgClass: string;
}

export const NODE_STYLES: Record<NodeType, NodeVisualStyle> = {
  client: {
    accentHex: '#38bdf8',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    borderClass: 'border-sky-500/40',
    iconBgClass: 'bg-sky-500/15 text-sky-300',
  },
  cdn: {
    accentHex: '#2dd4bf',
    badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
    borderClass: 'border-teal-500/40',
    iconBgClass: 'bg-teal-500/15 text-teal-300',
  },
  lb: {
    accentHex: '#60a5fa',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    borderClass: 'border-blue-500/40',
    iconBgClass: 'bg-blue-500/15 text-blue-300',
  },
  api: {
    accentHex: '#34d399',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    borderClass: 'border-emerald-500/40',
    iconBgClass: 'bg-emerald-500/15 text-emerald-300',
  },
  cache: {
    accentHex: '#fbbf24',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    borderClass: 'border-amber-500/40',
    iconBgClass: 'bg-amber-500/15 text-amber-300',
  },
  mq: {
    accentHex: '#fb923c',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    borderClass: 'border-orange-500/40',
    iconBgClass: 'bg-orange-500/15 text-orange-300',
  },
  worker: {
    accentHex: '#a3e635',
    badgeClass: 'bg-lime-500/15 text-lime-300 border-lime-500/30',
    borderClass: 'border-lime-500/40',
    iconBgClass: 'bg-lime-500/15 text-lime-300',
  },
  db: {
    accentHex: '#fb7185',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    borderClass: 'border-rose-500/40',
    iconBgClass: 'bg-rose-500/15 text-rose-300',
  },
  storage: {
    accentHex: '#94a3b8',
    badgeClass: 'bg-slate-500/20 text-slate-200 border-slate-400/30',
    borderClass: 'border-slate-500/40',
    iconBgClass: 'bg-slate-500/20 text-slate-200',
  },
};

export interface ArchFlowNodeData extends Record<string, unknown> {
  archNode: ArchNode;
  metrics: NodeMetrics;
  direction: LayoutDirection;
  isCriticalPath: boolean;
  isBottleneck: boolean;
  selected: boolean;
  onToggleKill: (nodeId: string) => void;
  onSelect: (nodeId: string) => void;
}

export type ArchFlowNode = Node<ArchFlowNodeData, 'archNode'>;

export interface LayoutPosition {
  x: number;
  y: number;
}

/**
 * Picks TB (top-to-bottom) layout on narrow or vertically tall canvases (phones, iPad portrait,
 * compact 1024x768 center pane) and LR (left-to-right) on wider desktop canvases.
 */
export function chooseLayoutDirection(canvasWidth: number, canvasHeight: number): LayoutDirection {
  if (canvasWidth <= 0 || canvasHeight <= 0) return 'LR';
  if (canvasWidth < 680 || canvasHeight > canvasWidth * 1.05) return 'TB';
  return 'LR';
}

/**
 * Computes deterministic LR or TB positions for an ArchSpec using @dagrejs/dagre.
 */
export function computeDagreLayout(
  spec: ArchSpec,
  direction: LayoutDirection = 'LR',
): Record<string, LayoutPosition> {
  const g = new dagre.graphlib.Graph();
  const isTB = direction === 'TB';
  g.setGraph({
    rankdir: direction,
    ranksep: isTB ? 56 : 74,
    nodesep: isTB ? 28 : 44,
    edgesep: 20,
    marginx: 24,
    marginy: 24,
  });
  g.setDefaultEdgeLabel(() => ({}));

  for (const n of spec.nodes) {
    g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const e of spec.edges) {
    g.setEdge(e.source, e.target);
  }

  dagre.layout(g);

  const positions: Record<string, LayoutPosition> = {};
  for (const n of spec.nodes) {
    const pt = g.node(n.id) as { x: number; y: number } | undefined;
    positions[n.id] = pt
      ? { x: Math.round(pt.x - NODE_WIDTH / 2), y: Math.round(pt.y - NODE_HEIGHT / 2) }
      : { x: 0, y: 0 };
  }
  return positions;
}

/**
 * Computes a readable initial viewport so node labels (>=11px) and Kill buttons (>=44px)
 * remain immediately readable and touchable on iPad/mobile/desktop; overflowing parts pan smoothly.
 */
export function computeReadableViewport(params: {
  spec: ArchSpec;
  positions: Record<string, LayoutPosition>;
  canvasWidth: number;
  canvasHeight: number;
  direction: LayoutDirection;
  minReadableZoom?: number;
}): { x: number; y: number; zoom: number } {
  const { spec, positions, canvasWidth, canvasHeight, direction, minReadableZoom = READABLE_MIN_ZOOM } = params;
  const pts = spec.nodes.map((n) => positions[n.id] ?? { x: 0, y: 0 });
  if (pts.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: 24, y: 64, zoom: minReadableZoom };
  }

  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxX = Math.max(...pts.map((p) => p.x + NODE_WIDTH));
  const maxY = Math.max(...pts.map((p) => p.y + NODE_HEIGHT));
  const graphW = Math.max(1, maxX - minX);
  const graphH = Math.max(1, maxY - minY);

  const topClearance = 64;
  const padX = 24;
  const padBottom = 28;
  const availW = Math.max(120, canvasWidth - padX * 2);
  const availH = Math.max(120, canvasHeight - topClearance - padBottom);

  const fitZoom = Math.min(availW / graphW, availH / graphH);

  // Entire graph fits cleanly at or above readable zoom -> center the whole graph.
  if (fitZoom >= minReadableZoom) {
    const zoom = Math.min(fitZoom, 1.05);
    return {
      x: Math.round((canvasWidth - graphW * zoom) / 2 - minX * zoom),
      y: Math.round(topClearance + (availH - graphH * zoom) / 2 - minY * zoom),
      zoom,
    };
  }

  // Clamp zoom to readable minimum and frame the entry point so user can pan the rest.
  const zoom = minReadableZoom;
  const clientNode = spec.nodes.find((n) => n.type === 'client') ?? spec.nodes[0]!;
  const entryPos = positions[clientNode.id] ?? { x: minX, y: minY };

  if (direction === 'TB') {
    const entryCenterX = entryPos.x + NODE_WIDTH / 2;
    return {
      x: Math.round(canvasWidth / 2 - entryCenterX * zoom),
      y: Math.round(topClearance - minY * zoom),
      zoom,
    };
  }

  const centeredY = topClearance + (availH - graphH * zoom) / 2 - minY * zoom;
  const safeTopY = topClearance - minY * zoom;
  return {
    x: Math.round(padX - minX * zoom),
    y: Math.round(graphH * zoom <= availH ? centeredY : safeTopY),
    zoom,
  };
}

export function buildCriticalEdgeSet(criticalPath: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i < criticalPath.length - 1; i++) {
    const src = criticalPath[i];
    const tgt = criticalPath[i + 1];
    if (src && tgt) set.add(`${src}->${tgt}`);
  }
  return set;
}

export function buildFlowGraph(params: {
  spec: ArchSpec;
  simResult: SimResult;
  positions: Record<string, LayoutPosition>;
  selectedNodeId: string | null;
  direction?: LayoutDirection;
  onToggleKill: (nodeId: string) => void;
  onSelect: (nodeId: string) => void;
}): { nodes: ArchFlowNode[]; edges: Edge[] } {
  const { spec, simResult, positions, selectedNodeId, direction = 'LR', onToggleKill, onSelect } = params;
  const metricsById = new Map(simResult.nodes.map((m) => [m.id, m]));
  const criticalNodeSet = new Set(simResult.criticalPath);
  const criticalEdgeSet = buildCriticalEdgeSet(simResult.criticalPath);
  const isTB = direction === 'TB';

  const nodes: ArchFlowNode[] = spec.nodes.map((archNode) => {
    const metrics = metricsById.get(archNode.id) ?? {
      id: archNode.id,
      type: archNode.type,
      inflowTps: 0,
      capacityTps: 1,
      utilization: 0,
      latencyMs: 0,
      monthlyUsd: 0,
      killed: false,
      down: false,
      spof: false,
    };
    return {
      id: archNode.id,
      type: 'archNode',
      position: positions[archNode.id] ?? { x: 0, y: 0 },
      sourcePosition: isTB ? Position.Bottom : Position.Right,
      targetPosition: isTB ? Position.Top : Position.Left,
      selected: selectedNodeId === archNode.id,
      data: {
        archNode,
        metrics,
        direction,
        isCriticalPath: simResult.syncAlive && criticalNodeSet.has(archNode.id),
        isBottleneck: simResult.bottleneckId === archNode.id && metrics.utilization > 0,
        selected: selectedNodeId === archNode.id,
        onToggleKill,
        onSelect,
      },
    };
  });

  const edges: Edge[] = spec.edges.map((e) => {
    const isAsync = e.mode === 'async';
    const isCritical = !isAsync && simResult.syncAlive && criticalEdgeSet.has(`${e.source}->${e.target}`);
    const sourceDown = metricsById.get(e.source)?.down ?? false;
    const targetDown = metricsById.get(e.target)?.down ?? false;
    const broken = !isAsync && (sourceDown || targetDown);

    const stroke = broken
      ? '#f43f5e'
      : isCritical
        ? '#38bdf8'
        : isAsync
          ? '#fb923c'
          : '#64748b';

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'smoothstep',
      animated: isAsync && !sourceDown,
      zIndex: isCritical ? 20 : isAsync ? 10 : 1,
      label: isAsync ? 'async' : isCritical ? 'critical' : undefined,
      labelStyle: {
        fill: isAsync ? '#fdba74' : '#7dd3fc',
        fontSize: 11,
        fontWeight: 600,
      },
      labelBgStyle: {
        fill: '#0d131c',
        fillOpacity: 0.92,
      },
      labelBgPadding: [5, 2] as [number, number],
      labelBgBorderRadius: 4,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: stroke,
        width: 16,
        height: 16,
      },
      style: {
        stroke,
        strokeWidth: isCritical ? 3 : isAsync ? 2 : 1.75,
        strokeDasharray: isAsync ? '6 4' : broken ? '3 3' : undefined,
        opacity: broken ? 0.65 : 1,
      },
      data: {
        mode: e.mode,
        isCritical,
        broken,
      },
    };
  });

  return { nodes, edges };
}
