import type { CoordinateExtent, Edge, Node, Viewport } from '@xyflow/react';
import { Position } from '@xyflow/react';
import type { ArchNode, ArchSpec, NodeType } from '@shared/dsl';
import type { NodeMetrics, SimResult } from '@shared/simulator';
import { nodeSummary } from '../components/NodeCardView';
import { type EdgeFlow, edgeFlows } from './flow';
import { CARD_H, CARD_W, clampToLane, computeLaneLayout, computeLanePositions, type LaneLayout, type LaneTone, NODE_TONE } from './lanes';

export type LayoutDirection = 'LR' | 'TB';

export const CANVAS_MIN_ZOOM = 0.35;
export const CANVAS_MAX_ZOOM = 1.6;
/** 화면 맞춤이 카드를 키우는 한계 */
export const FIT_MAX_ZOOM = 1.3;
export const MIN_VISIBLE_OVERLAP_PX = 24;

export interface ViewportInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface NodeVisualStyle {
  /** 역할 색을 채운 아이콘 바탕과 그 위의 글자색 */
  iconBgClass: string;
}

const TONE_CLASS: Record<LaneTone, string> = {
  in: 'bg-lane-in text-on-solid',
  svc: 'bg-lane-svc text-on-solid',
  store: 'bg-lane-store text-on-solid',
  async: 'bg-lane-async text-on-solid',
};

export const NODE_STYLES = Object.fromEntries(
  Object.entries(NODE_TONE).map(([type, tone]) => [type, { iconBgClass: TONE_CLASS[tone] }]),
) as Record<NodeType, NodeVisualStyle>;

export type ZoomTier = 'compact-lg' | 'compact-md' | 'detailed';

/**
 * 배율에 따라 카드의 글자 크기 단계를 고른다. 이름이 화면에서 늘 11px 이상으로 보인다.
 * - compact-lg (z < 0.56): 32px, 0.35에서 11.2px
 * - compact-md (0.56 <= z < 0.85): 20px, 0.56에서 11.2px
 * - detailed (z >= 0.85): 13px, 0.85에서 11.05px
 */
export function getZoomTier(zoom: number): ZoomTier {
  if (zoom < 0.56) return 'compact-lg';
  if (zoom < 0.85) return 'compact-md';
  return 'detailed';
}

export interface ArchFlowNodeData extends Record<string, unknown> {
  archNode: ArchNode;
  metrics: NodeMetrics;
  direction: LayoutDirection;
  /** 상태가 번지는 지연 시간(ms) */
  delayMs: number;
  /** 방금 추가되거나 바뀐 부품 */
  flash: boolean;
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
  if (canvasWidth < 720 || canvasHeight > canvasWidth * 0.8) return 'TB';
  return 'LR';
}

/** `App.tsx`가 아직 쓰는 옛 이름. 칸 배치를 그대로 돌려준다. */
export function computeDagreLayout(spec: ArchSpec, direction: LayoutDirection = 'LR'): Record<string, LayoutPosition> {
  return computeLanePositions(spec, direction);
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
    return { minX: 0, minY: 0, maxX: CARD_W, maxY: CARD_H };
  }
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxX = Math.max(...pts.map((p) => p.x + CARD_W));
  const maxY = Math.max(...pts.map((p) => p.y + CARD_H));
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
  // Slack around the screen: without it a fully fitted diagram cannot be panned at all.
  const slackX = (canvasWidth * 0.3) / viewport.zoom;
  const slackY = (canvasHeight * 0.3) / viewport.zoom;
  return [
    [Math.min(base[0][0], left - slackX), Math.min(base[0][1], top - slackY)],
    [
      Math.max(base[1][0], left + canvasWidth / viewport.zoom + slackX),
      Math.max(base[1][1], top + canvasHeight / viewport.zoom + slackY),
    ],
  ];
}

/** 고른 부품이 화면 끝에 붙지 않게 남기는 틈. 캔버스 위에 떠 있는 버튼은 없다. */
export function getFitViewInsets(canvasWidth: number, canvasHeight: number): ViewportInsets {
  const gap = Math.min(6, canvasWidth * 0.02, canvasHeight * 0.02);
  return { top: gap, right: gap, bottom: gap, left: gap };
}

/** 화면에 맞출 영역. 칸 제목과, 끌어서 배치 밖으로 나간 카드까지 넣는다. */
export function computeFitFrame(positions: Record<string, LayoutPosition>, layout?: LaneLayout): NodeBounds {
  const b = computeNodeBounds(positions);
  if (!layout) return { minX: b.minX - 12, minY: b.minY - 12, maxX: b.maxX + 12, maxY: b.maxY + 12 };
  return layout.direction === 'LR'
    ? { minX: 0, minY: 0, maxX: layout.width, maxY: Math.max(layout.height, b.maxY + 42) }
    : { minX: Math.min(0, b.minX - 12), minY: 0, maxX: Math.max(layout.width, b.maxX + 12), maxY: layout.height };
}

/** 가로 배치에서 남는 높이가 있을 때 칸 제목과 첫 카드 사이에 더 두는 최대 간격 */
const MAX_HEAD_GAP = 110;
/** 세로 배치가 캔버스보다 넓을 때 칸 제목이 차지하는 폭(화면 px) */
const TITLE_GUTTER_TB = 72;

/**
 * 칸 전체가 보이는 화면을 구한다. 가로로는 가운데에 놓는다.
 * 세로로는 위에서 시작한다. 가로 배치는 남는 높이의 절반(최대 110)만큼 카드를 내리고, 칸 제목은 `LaneBackdrop`이 캔버스 맨 위에 둔다.
 */
export function computeFitViewport(params: {
  positions: Record<string, LayoutPosition>;
  canvasWidth: number;
  canvasHeight: number;
  layout?: LaneLayout;
}): Viewport {
  const { positions, canvasWidth, canvasHeight, layout } = params;
  if (Object.keys(positions).length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }
  const frame = computeFitFrame(positions, layout);
  const w = frame.maxX - frame.minX;
  const h = frame.maxY - frame.minY;
  const raw = Math.min(FIT_MAX_ZOOM, canvasWidth / w, canvasHeight / h);
  // 올림하면 끝이 잘리므로 내린다
  const zoom = Math.max(CANVAS_MIN_ZOOM, Math.floor(raw * 1000) / 1000);
  const spare = Math.max(0, canvasHeight / zoom - h);
  const drop = layout?.direction === 'TB' ? 0 : Math.min(MAX_HEAD_GAP, spare / 2);
  const slackX = canvasWidth - w * zoom;
  // 최소 배율에서도 폭이 넘치면 첫 부품부터 보이고, 왼쪽에 칸 제목 자리를 둔다
  const left = slackX >= -1 ? slackX / 2 : layout?.direction === 'TB' ? TITLE_GUTTER_TB : 0;
  return {
    x: Math.round((left - frame.minX * zoom) * 100) / 100,
    y: Math.round((drop - frame.minY) * zoom * 100) / 100,
    zoom,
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
    const right = (p.x + CARD_W) * viewport.zoom + viewport.x;
    const bottom = (p.y + CARD_H) * viewport.zoom + viewport.y;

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

  const reqW = Math.min(minOverlapPx, CARD_W * zoom * 0.85, canvasWidth * 0.4);
  const reqH = Math.min(minOverlapPx, CARD_H * zoom * 0.85, canvasHeight * 0.4);

  let bestX = viewport.x;
  let bestY = viewport.y;
  let bestDistSq = Infinity;

  for (const p of pts) {
    const rx0 = reqW - (p.x + CARD_W) * zoom;
    const rx1 = canvasWidth - reqW - p.x * zoom;
    const ry0 = reqH - (p.y + CARD_H) * zoom;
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
  const right = (nodePosition.x + CARD_W) * zoom + viewport.x;
  const top = nodePosition.y * zoom + viewport.y;
  const bottom = (nodePosition.y + CARD_H) * zoom + viewport.y;

  const safeLeft = insets.left;
  const safeRight = canvasWidth - insets.right;
  const safeTop = insets.top;
  const safeBottom = canvasHeight - insets.bottom;

  let nextX = viewport.x;
  let nextY = viewport.y;

  if (right - left > safeRight - safeLeft) {
    nextX = safeLeft + (safeRight - safeLeft) / 2 - (nodePosition.x + CARD_W / 2) * zoom;
  } else if (left < safeLeft) {
    nextX += safeLeft - left;
  } else if (right > safeRight) {
    nextX -= right - safeRight;
  }

  if (bottom - top > safeBottom - safeTop) {
    nextY = safeTop + (safeBottom - safeTop) / 2 - (nodePosition.y + CARD_H / 2) * zoom;
  } else if (top < safeTop) {
    nextY += safeTop - top;
  } else if (bottom > safeBottom) {
    nextY -= bottom - safeBottom;
  }

  return constrainViewportToNodes({ x: nextX, y: nextY, zoom }, positions, canvasWidth, canvasHeight);
}

/** 선이 들고 다니는 값. 위치는 넣지 않아서 부품을 끌어도 선 객체가 그대로다. */
export interface ArchFlowEdgeData extends Record<string, unknown> {
  flow: EdgeFlow;
  delayMs: number;
  isCritical: boolean;
  broken: boolean;
}
export type ArchFlowEdge = Edge<ArchFlowEdgeData, 'flow'>;

export interface FlowGraphParams {
  spec: ArchSpec;
  simResult: SimResult;
  positions: Record<string, LayoutPosition>;
  selectedNodeId: string | null;
  direction?: LayoutDirection;
  onToggleKill: (nodeId: string) => void;
  onSelect: (nodeId: string) => void;
  waveDelays?: Readonly<Record<string, number>>;
  flashNodeIds?: readonly string[];
}

export interface FlowGraph {
  nodes: ArchFlowNode[];
  edges: ArchFlowEdge[];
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
    const onlyPositionsChanged =
      prev !== null &&
      prev.params.spec === params.spec &&
      prev.params.simResult === params.simResult &&
      prev.params.selectedNodeId === params.selectedNodeId &&
      (prev.params.direction ?? 'LR') === (params.direction ?? 'LR') &&
      prev.params.onToggleKill === params.onToggleKill &&
      prev.params.onSelect === params.onSelect &&
      prev.params.waveDelays === params.waveDelays &&
      prev.params.flashNodeIds === params.flashNodeIds;

    const graph: FlowGraph = onlyPositionsChanged
      ? {
          nodes: prev.graph.nodes.map((node) => {
            const pos = params.positions[node.id];
            if (!pos || (pos.x === node.position.x && pos.y === node.position.y)) return node;
            return { ...node, position: pos };
          }),
          edges: prev.graph.edges,
        }
      : buildFlowGraph(params);
    last = { params, graph };
    return graph;
  };
}

/** 부품이 움직일 수 있는 범위. 마우스와 방향키 모두 자기 칸 안에 가둔다. */
function dragExtent(layout: LaneLayout, type: NodeType): CoordinateExtent {
  const lo = clampToLane(layout, type, { x: -Infinity, y: -Infinity });
  const hi = clampToLane(layout, type, { x: Infinity, y: Infinity });
  return [
    [lo.x, lo.y],
    [hi.x + CARD_W, hi.y + CARD_H],
  ];
}

const IDLE_METRICS = { inflowTps: 0, capacityTps: 1, utilization: 0, latencyMs: 0, monthlyUsd: 0, killed: false, down: false, spof: false };
const EDGE_STATE_LABEL = { flow: '', jam: ', 받는 쪽 과부하', cut: ', 끊김' } as const;

export function buildFlowGraph(params: FlowGraphParams): FlowGraph {
  const { spec, simResult, positions, selectedNodeId, direction = 'LR', onToggleKill, onSelect, waveDelays, flashNodeIds } = params;
  const metricsById = new Map(simResult.nodes.map((m) => [m.id, m]));
  const labels = new Map(spec.nodes.map((n) => [n.id, n.label]));
  const layout = computeLaneLayout(spec, direction);
  const isTB = direction === 'TB';

  const nodes: ArchFlowNode[] = spec.nodes.map((archNode) => {
    const metrics = metricsById.get(archNode.id) ?? { ...IDLE_METRICS, id: archNode.id, type: archNode.type };
    const selected = selectedNodeId === archNode.id;
    return {
      id: archNode.id,
      type: 'archNode',
      position: positions[archNode.id] ?? { x: 0, y: 0 },
      extent: dragExtent(layout, archNode.type),
      // Cards have a fixed size. Without `measured`, React Flow treats every new node object as
      // unmeasured: it sets visibility:hidden and unmounts its edges until the next measurement.
      measured: { width: CARD_W, height: CARD_H },
      sourcePosition: isTB ? Position.Bottom : Position.Right,
      targetPosition: isTB ? Position.Top : Position.Left,
      selected,
      zIndex: selected ? 15 : 10,
      ariaLabel: nodeSummary(archNode, metrics),
      domAttributes: { 'aria-roledescription': '부품', 'aria-current': selected || undefined },
      data: {
        archNode,
        metrics,
        direction,
        delayMs: waveDelays?.[archNode.id] ?? 0,
        flash: flashNodeIds?.includes(archNode.id) ?? false,
        onToggleKill,
        onSelect,
      },
    };
  });

  const edges: ArchFlowEdge[] = edgeFlows(spec, simResult, selectedNodeId).map((flow) => ({
    id: flow.id,
    source: flow.source,
    target: flow.target,
    type: 'flow',
    zIndex: flow.critical ? 6 : flow.kind === 'async' ? 5 : 2,
    // 화면의 선은 FlowPath와 CSS가 그린다. 아래 넷은 선의 종류를 엣지 객체에서도 확인하는 기존 검사를 위해 남긴다.
    animated: flow.kind === 'async' && flow.state !== 'cut',
    label: flow.kind === 'async' ? '비동기' : undefined,
    style: { strokeWidth: flow.critical ? 3 : flow.kind === 'async' ? 2 : 1.75, strokeDasharray: flow.kind === 'async' ? '6 4' : flow.state === 'cut' ? '3 3' : undefined },
    ariaLabel: `${labels.get(flow.source)}에서 ${labels.get(flow.target)}, ${flow.kind === 'async' ? '비동기' : '동기'}${EDGE_STATE_LABEL[flow.state]}`,
    data: {
      flow,
      // 선은 두 부품 가운데 먼저 바뀌는 쪽과 함께 바뀐다
      delayMs: Math.min(waveDelays?.[flow.source] ?? 0, waveDelays?.[flow.target] ?? 0),
      isCritical: flow.critical,
      broken: flow.state === 'cut',
    },
  }));

  return { nodes, edges };
}
