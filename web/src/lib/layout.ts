import dagre from '@dagrejs/dagre';
import type { CoordinateExtent, Edge, Node, Viewport } from '@xyflow/react';
import { MarkerType, Position } from '@xyflow/react';
import type { ArchNode, ArchSpec, NodeType } from '@shared/dsl';
import type { NodeMetrics, SimResult } from '@shared/simulator';

export type LayoutDirection = 'LR' | 'TB';

export const NODE_WIDTH = 248;
export const NODE_HEIGHT = 96;
export const DAGRE_RANKSEP_LR = 124;
export const DAGRE_NODESEP_LR = 84;
export const DAGRE_RANKSEP_TB = 120;
export const DAGRE_NODESEP_TB = 82;
export const CANVAS_MIN_ZOOM = 0.35;
export const CANVAS_MAX_ZOOM = 1.6;
export const MIN_VISIBLE_OVERLAP_PX = 24;

export interface ViewportInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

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

export type ZoomTier = 'compact-lg' | 'compact-md' | 'detailed';

/**
 * Selects card density tier from zoom so rendered label font size (cssPx * zoom)
 * stays >= 11px across [0.35, 1.6]:
 * - compact-lg (z < 0.52): 32px label -> >= 11.2px at 0.35
 * - compact-md (0.52 <= z < 0.82): 24px label -> >= 12.48px at 0.52
 * - detailed (z >= 0.82): 14px label -> >= 11.48px at 0.82
 */
export function getZoomTier(zoom: number): ZoomTier {
  if (zoom < 0.52) return 'compact-lg';
  if (zoom < 0.82) return 'compact-md';
  return 'detailed';
}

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
    edgesep: 28,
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
 * Paired with per-frame constrainViewportToNodes so users can pan freely across all nodes
 * without ever reaching an empty frame.
 */
export function computeTranslateExtent(
  positions: Record<string, LayoutPosition>,
  padding = 48,
): CoordinateExtent {
  const bounds = computeNodeBounds(positions);
  return [
    [bounds.minX - padding, bounds.minY - padding],
    [bounds.maxX + padding, bounds.maxY + padding],
  ];
}

/**
 * Node-bounds extent widened to include what is currently on screen.
 * d3-zoom snaps the viewport back inside its extent on the first pan frame, so an extent
 * that excludes the current view makes the canvas hop the moment a drag starts.
 */
export function computeStableTranslateExtent(
  positions: Record<string, LayoutPosition>,
  viewport: Viewport,
  canvasWidth: number,
  canvasHeight: number,
): CoordinateExtent {
  const base = computeTranslateExtent(positions);
  if (canvasWidth <= 0 || canvasHeight <= 0 || viewport.zoom <= 0) return base;
  const left = -viewport.x / viewport.zoom;
  const top = -viewport.y / viewport.zoom;
  return [
    [Math.min(base[0][0], left), Math.min(base[0][1], top)],
    [
      Math.max(base[1][0], left + canvasWidth / viewport.zoom),
      Math.max(base[1][1], top + canvasHeight / viewport.zoom),
    ],
  ];
}

/**
 * Returns safe canvas insets for floating canvas chrome (top-left toggle/legend,
 * bottom-left zoom controls, bottom-right Fit/Reset buttons) so fitView never
 * places nodes behind floating UI chrome.
 */
export function getFitViewInsets(canvasWidth: number, canvasHeight: number): ViewportInsets {
  if (canvasWidth < 520) {
    // Mobile: top-left LR|TB and bottom-left/bottom-right edge controls sit on left/right edges
    // while TB entry/exit nodes sit centered; keep compact vertical insets so all 8 nodes fit at >=0.35.
    return { top: 14, right: 16, bottom: 14, left: 16 };
  }
  if (canvasWidth < 900 || canvasHeight > canvasWidth) {
    return { top: 56, right: 24, bottom: 64, left: 24 };
  }
  return { top: 58, right: 28, bottom: 66, left: 28 };
}

/**
 * Computes exact fitView viewport so ALL nodes fit inside [insets.left..W-insets.right]
 * x [insets.top..H-insets.bottom] within [minZoom, maxZoom].
 */
export function computeFitViewport(params: {
  positions: Record<string, LayoutPosition>;
  canvasWidth: number;
  canvasHeight: number;
  insets?: ViewportInsets;
  minZoom?: number;
  maxZoom?: number;
}): Viewport {
  const {
    positions,
    canvasWidth,
    canvasHeight,
    insets = getFitViewInsets(canvasWidth, canvasHeight),
    minZoom = CANVAS_MIN_ZOOM,
    maxZoom = CANVAS_MAX_ZOOM,
  } = params;

  const pts = Object.values(positions);
  if (pts.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const bounds = computeNodeBounds(positions);
  const graphW = Math.max(1, bounds.maxX - bounds.minX);
  const graphH = Math.max(1, bounds.maxY - bounds.minY);

  const availW = Math.max(80, canvasWidth - insets.left - insets.right);
  const availH = Math.max(80, canvasHeight - insets.top - insets.bottom);

  const rawZoom = Math.min(availW / graphW, availH / graphH);
  const zoom = Math.max(minZoom, Math.min(maxZoom, rawZoom));

  const x = insets.left + (availW - graphW * zoom) / 2 - bounds.minX * zoom;
  const y = insets.top + (availH - graphH * zoom) / 2 - bounds.minY * zoom;

  return {
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    zoom: Math.round(zoom * 1000) / 1000,
  };
}

/**
 * Counts how many nodes overlap the canvas viewport by at least `minOverlapPx`
 * on BOTH horizontal and vertical axes.
 */
export function countVisibleNodes(
  viewport: Viewport,
  positions: Record<string, LayoutPosition>,
  canvasWidth: number,
  canvasHeight: number,
  minOverlapPx = 20,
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
    const reqW = Math.min(minOverlapPx, (right - left) * 0.9);
    const reqH = Math.min(minOverlapPx, (bottom - top) * 0.9);

    if (overlapW >= reqW && overlapH >= reqH) {
      count += 1;
    }
  }
  return count;
}

function clampNum(value: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  return Math.max(min, Math.min(max, value));
}

/**
 * Per-frame viewport constraint: projects `(x, y)` onto the exact closed union of
 * per-node valid viewport rectangles `Valid(k) = U_i R_i` where node `i` overlaps
 * `[0, canvasWidth] x [0, canvasHeight]` by at least `minOverlapPx` (default 24px > 20px)
 * in both width and height.
 *
 * Guarantees:
 * - Zero blank frames during mouse drag, touch drag, pinch, or wheel zoom.
 * - Blocks drifting into empty strips beside 1-column ranks and gaps between branches.
 * - Continuous Euclidean projection along boundary edges -> zero bounce, zero jitter.
 */
export function constrainViewportToNodes(
  viewport: Viewport,
  positions: Record<string, LayoutPosition>,
  canvasWidth: number,
  canvasHeight: number,
  minOverlapPx = MIN_VISIBLE_OVERLAP_PX,
): Viewport {
  const zoom = Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, viewport.zoom));
  const pts = Object.values(positions);
  if (pts.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: viewport.x, y: viewport.y, zoom };
  }

  const reqW = Math.min(minOverlapPx, NODE_WIDTH * zoom * 0.85, canvasWidth * 0.4);
  const reqH = Math.min(minOverlapPx, NODE_HEIGHT * zoom * 0.85, canvasHeight * 0.4);

  let bestX = viewport.x;
  let bestY = viewport.y;
  let bestDistSq = Infinity;

  for (const p of pts) {
    const rx0 = reqW - (p.x + NODE_WIDTH) * zoom;
    const rx1 = canvasWidth - reqW - p.x * zoom;
    const ry0 = reqH - (p.y + NODE_HEIGHT) * zoom;
    const ry1 = canvasHeight - reqH - p.y * zoom;

    const cx = clampNum(viewport.x, rx0, rx1);
    const cy = clampNum(viewport.y, ry0, ry1);

    const dx = cx - viewport.x;
    const dy = cy - viewport.y;
    const distSq = dx * dx + dy * dy;

    if (distSq === 0) {
      return { x: viewport.x, y: viewport.y, zoom };
    }
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestX = cx;
      bestY = cy;
    }
  }

  return { x: bestX, y: bestY, zoom };
}

/**
 * Ensures the selected node remains comfortably visible inside the canvas
 * (e.g., when opening a docked drawer narrows the canvas).
 */
export function focusNodeInViewport(params: {
  viewport: Viewport;
  nodePosition: LayoutPosition;
  positions: Record<string, LayoutPosition>;
  canvasWidth: number;
  canvasHeight: number;
  insets?: ViewportInsets;
}): Viewport {
  const {
    viewport,
    nodePosition,
    positions,
    canvasWidth,
    canvasHeight,
    insets = getFitViewInsets(canvasWidth, canvasHeight),
  } = params;

  if (canvasWidth <= 0 || canvasHeight <= 0) return viewport;

  const zoom = Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, viewport.zoom));
  const left = nodePosition.x * zoom + viewport.x;
  const right = (nodePosition.x + NODE_WIDTH) * zoom + viewport.x;
  const top = nodePosition.y * zoom + viewport.y;
  const bottom = (nodePosition.y + NODE_HEIGHT) * zoom + viewport.y;

  const safeLeft = insets.left;
  const safeRight = canvasWidth - insets.right;
  const safeTop = insets.top;
  const safeBottom = canvasHeight - insets.bottom;

  let nextX = viewport.x;
  let nextY = viewport.y;

  if (right - left > safeRight - safeLeft) {
    nextX = safeLeft + (safeRight - safeLeft) / 2 - (nodePosition.x + NODE_WIDTH / 2) * zoom;
  } else if (left < safeLeft) {
    nextX += safeLeft - left;
  } else if (right > safeRight) {
    nextX -= right - safeRight;
  }

  if (bottom - top > safeBottom - safeTop) {
    nextY = safeTop + (safeBottom - safeTop) / 2 - (nodePosition.y + NODE_HEIGHT / 2) * zoom;
  } else if (top < safeTop) {
    nextY += safeTop - top;
  } else if (bottom > safeBottom) {
    nextY -= bottom - safeBottom;
  }

  return constrainViewportToNodes({ x: nextX, y: nextY, zoom }, positions, canvasWidth, canvasHeight);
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

function isLongJumpEdge(
  edge: { source: string; target: string },
  positions: Record<string, LayoutPosition>,
  direction: LayoutDirection,
): boolean {
  const src = positions[edge.source];
  const tgt = positions[edge.target];
  if (!src || !tgt) return false;
  return direction === 'TB'
    ? Math.abs(tgt.y - src.y) > (NODE_HEIGHT + DAGRE_RANKSEP_TB) * 1.45
    : Math.abs(tgt.x - src.x) > (NODE_WIDTH + DAGRE_RANKSEP_LR) * 1.45;
}

export interface FlowGraphParams {
  spec: ArchSpec;
  simResult: SimResult;
  positions: Record<string, LayoutPosition>;
  selectedNodeId: string | null;
  direction?: LayoutDirection;
  onToggleKill: (nodeId: string) => void;
  onSelect: (nodeId: string) => void;
}

export interface FlowGraph {
  nodes: ArchFlowNode[];
  edges: Edge[];
}

/**
 * Stateful wrapper around buildFlowGraph for drag frames: when only positions changed,
 * every node that did not move and every edge keeps its object identity, so React Flow
 * re-renders just the dragged card.
 */
export function createFlowGraphBuilder(): (params: FlowGraphParams) => FlowGraph {
  let last: { params: FlowGraphParams; graph: FlowGraph } | null = null;

  return (params) => {
    const prev = last;
    const direction = params.direction ?? 'LR';
    const onlyPositionsChanged =
      prev !== null &&
      prev.params.spec === params.spec &&
      prev.params.simResult === params.simResult &&
      prev.params.selectedNodeId === params.selectedNodeId &&
      (prev.params.direction ?? 'LR') === direction &&
      prev.params.onToggleKill === params.onToggleKill &&
      prev.params.onSelect === params.onSelect;

    let graph: FlowGraph;
    if (!onlyPositionsChanged) {
      graph = buildFlowGraph(params);
    } else {
      const edgesUnchanged = params.spec.edges.every(
        (e) =>
          isLongJumpEdge(e, prev.params.positions, direction) === isLongJumpEdge(e, params.positions, direction),
      );
      graph = {
        nodes: prev.graph.nodes.map((node) => {
          const pos = params.positions[node.id];
          if (!pos || (pos.x === node.position.x && pos.y === node.position.y)) return node;
          return { ...node, position: pos };
        }),
        edges: edgesUnchanged ? prev.graph.edges : buildFlowGraph(params).edges,
      };
    }
    last = { params, graph };
    return graph;
  };
}

export function buildFlowGraph(params: FlowGraphParams): FlowGraph {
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
      // Cards have a fixed size. Without `measured`, React Flow treats every new node object as
      // unmeasured: it sets visibility:hidden and unmounts its edges until the next measurement.
      measured: { width: NODE_WIDTH, height: NODE_HEIGHT },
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

    const isLongJump = isLongJumpEdge(e, positions, direction);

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
        fontSize: 11,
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
