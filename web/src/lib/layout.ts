import dagre from '@dagrejs/dagre';
import type { CoordinateExtent, Edge, Node, Viewport } from '@xyflow/react';
import { MarkerType, Position } from '@xyflow/react';
import type { ArchNode, ArchSpec, NodeType } from '@shared/dsl';
import type { NodeMetrics, SimResult } from '@shared/simulator';

export type LayoutDirection = 'LR' | 'TB';

export const NODE_WIDTH = 240;
export const NODE_HEIGHT = 172;
export const DAGRE_RANKSEP_LR = 140;
export const DAGRE_NODESEP_LR = 92;
export const DAGRE_RANKSEP_TB = 132;
export const DAGRE_NODESEP_TB = 88;
export const CANVAS_MIN_ZOOM = 0.35;
export const CANVAS_MAX_ZOOM = 1.6;
export const TRANSLATE_EXTENT_PADDING = 72;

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
 * Picks TB (top-to-bottom) layout on narrow or vertically tall canvases (phones, tablet portrait)
 * and LR (left-to-right) on wider landscape canvases.
 */
export function chooseLayoutDirection(canvasWidth: number, canvasHeight: number): LayoutDirection {
  if (canvasWidth <= 0 || canvasHeight <= 0) return 'LR';
  if (canvasWidth < 720 || canvasHeight > canvasWidth * 1.05) return 'TB';
  return 'LR';
}

/**
 * Computes deterministic LR or TB positions for an ArchSpec using @dagrejs/dagre v3.
 * Enforces ranksep >= 120 and nodesep >= 80 to guarantee zero node/label collisions.
 */
export function computeDagreLayout(
  spec: ArchSpec,
  direction: LayoutDirection = 'LR',
): Record<string, LayoutPosition> {
  const g = new dagre.graphlib.Graph();
  const isTB = direction === 'TB';
  g.setGraph({
    rankdir: direction,
    ranksep: isTB ? DAGRE_RANKSEP_TB : DAGRE_RANKSEP_LR,
    nodesep: isTB ? DAGRE_NODESEP_TB : DAGRE_NODESEP_LR,
    edgesep: 32,
    marginx: 32,
    marginy: 32,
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

export interface NodeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function computeNodeBounds(positions: Record<string, LayoutPosition>): NodeBounds {
  const pts = Object.values(positions);
  if (pts.length === 0) {
    return { minX: 0, minY: 0, maxX: NODE_WIDTH, maxY: NODE_HEIGHT };
  }
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxX = Math.max(...pts.map((p) => p.x + NODE_WIDTH));
  const maxY = Math.max(...pts.map((p) => p.y + NODE_HEIGHT));
  return { minX, minY, maxX, maxY };
}

/**
 * Computes React Flow translateExtent around node bounding box with modest padding.
 */
export function computeTranslateExtent(
  positions: Record<string, LayoutPosition>,
  padding = TRANSLATE_EXTENT_PADDING,
): CoordinateExtent {
  const bounds = computeNodeBounds(positions);
  return [
    [bounds.minX - padding, bounds.minY - padding],
    [bounds.maxX + padding, bounds.maxY + padding],
  ];
}

/**
 * Counts how many nodes are visibly intersecting the canvas viewport.
 */
export function countVisibleNodes(
  viewport: Viewport,
  positions: Record<string, LayoutPosition>,
  canvasWidth: number,
  canvasHeight: number,
  minOverlapScreenPx = 16,
): number {
  const pts = Object.values(positions);
  if (pts.length === 0 || canvasWidth <= 0 || canvasHeight <= 0 || viewport.zoom <= 0) return 0;

  let count = 0;
  for (const p of pts) {
    const left = p.x * viewport.zoom + viewport.x;
    const top = p.y * viewport.zoom + viewport.y;
    const right = (p.x + NODE_WIDTH) * viewport.zoom + viewport.x;
    const bottom = (p.y + NODE_HEIGHT) * viewport.zoom + viewport.y;

    const overlapW = Math.min(right, canvasWidth) - Math.max(left, 0);
    const overlapH = Math.min(bottom, canvasHeight) - Math.max(top, 0);
    const reqW = Math.min(minOverlapScreenPx, (right - left) * 0.5);
    const reqH = Math.min(minOverlapScreenPx, (bottom - top) * 0.5);

    if (overlapW >= reqW && overlapH >= reqH) {
      count += 1;
    }
  }
  return count;
}

/**
 * Ensures at least one node remains clearly visible inside the viewport at any zoom/screen size,
 * even if the user drags into an empty corner of a sparse DAG's bounding box.
 */
export function clampViewportForVisibility(
  viewport: Viewport,
  positions: Record<string, LayoutPosition>,
  canvasWidth: number,
  canvasHeight: number,
): Viewport | null {
  const pts = Object.values(positions);
  if (pts.length === 0 || canvasWidth <= 0 || canvasHeight <= 0 || viewport.zoom <= 0) return null;

  if (countVisibleNodes(viewport, positions, canvasWidth, canvasHeight, 24) > 0) {
    return null;
  }

  // Find the node closest to the current viewport center in world coordinates.
  const viewCenterWorldX = (canvasWidth / 2 - viewport.x) / viewport.zoom;
  const viewCenterWorldY = (canvasHeight / 2 - viewport.y) / viewport.zoom;

  let closest = pts[0]!;
  let minDistSq = Infinity;
  for (const p of pts) {
    const cx = p.x + NODE_WIDTH / 2;
    const cy = p.y + NODE_HEIGHT / 2;
    const dSq = (cx - viewCenterWorldX) ** 2 + (cy - viewCenterWorldY) ** 2;
    if (dSq < minDistSq) {
      minDistSq = dSq;
      closest = p;
    }
  }

  // Shift viewport minimally so the closest node overlaps the canvas by at least `margin` px.
  const marginX = Math.min(64, canvasWidth * 0.25, NODE_WIDTH * viewport.zoom * 0.6);
  const marginY = Math.min(64, canvasHeight * 0.25, NODE_HEIGHT * viewport.zoom * 0.6);

  const nodeLeft = closest.x * viewport.zoom + viewport.x;
  const nodeRight = (closest.x + NODE_WIDTH) * viewport.zoom + viewport.x;
  const nodeTop = closest.y * viewport.zoom + viewport.y;
  const nodeBottom = (closest.y + NODE_HEIGHT) * viewport.zoom + viewport.y;

  let nextX = viewport.x;
  let nextY = viewport.y;

  if (nodeRight < marginX) {
    nextX += marginX - nodeRight;
  } else if (nodeLeft > canvasWidth - marginX) {
    nextX -= nodeLeft - (canvasWidth - marginX);
  }

  if (nodeBottom < marginY) {
    nextY += marginY - nodeBottom;
  } else if (nodeTop > canvasHeight - marginY) {
    nextY -= nodeTop - (canvasHeight - marginY);
  }

  return {
    x: Math.round(nextX),
    y: Math.round(nextY),
    zoom: viewport.zoom,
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
      zIndex: selectedNodeId === archNode.id ? 15 : 10,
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

    // Check if edge spans more than 1 rank (long jump edge) — avoid midpoint label colliding with intermediate rank nodes.
    const srcPos = positions[e.source];
    const tgtPos = positions[e.target];
    const primarySpan = srcPos && tgtPos
      ? isTB
        ? Math.abs(tgtPos.y - srcPos.y)
        : Math.abs(tgtPos.x - srcPos.x)
      : 0;
    const isLongJump = primarySpan > (isTB ? (NODE_HEIGHT + DAGRE_RANKSEP_TB) * 1.45 : (NODE_WIDTH + DAGRE_RANKSEP_LR) * 1.45);

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'smoothstep',
      animated: isAsync && !sourceDown,
      zIndex: isCritical ? 6 : isAsync ? 5 : 2,
      label: isAsync ? 'async' : isCritical && !isLongJump ? 'critical' : undefined,
      labelStyle: {
        fill: isAsync ? '#fdba74' : '#7dd3fc',
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.02em',
      },
      labelBgStyle: {
        fill: '#0b111b',
        fillOpacity: 0.94,
        stroke: isAsync ? 'rgba(251, 146, 60, 0.35)' : 'rgba(56, 189, 248, 0.35)',
        strokeWidth: 1,
      },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 6,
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
