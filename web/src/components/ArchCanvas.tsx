import { type CSSProperties, type KeyboardEvent, type PointerEvent, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  type Connection,
  type CoordinateExtent,
  type Edge,
  type EdgeTypes,
  type NodeTypes,
  type OnNodesChange,
  ReactFlow,
  ReactFlowProvider,
  useOptionsStore,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './canvas.css';
import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { canLink } from '../lib/edit';
import { computeLaneLayout, type Point } from '../lib/lanes';
import {
  type ArchFlowEdge,
  type ArchFlowNode,
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_ZOOM,
  chooseLayoutDirection,
  computeFitViewport,
  computeStableTranslateExtent,
  computeTranslateExtent,
  constrainViewportToNodes,
  createFlowGraphBuilder,
  focusNodeInViewport,
  type LayoutDirection,
  type LayoutPosition,
} from '../lib/layout';
import { ArchNodeCard } from './ArchNodeCard';
import { CanvasSceneContext, createCanvasScene } from './canvasScene';
import { FlowEdge } from './FlowEdge';
import { LaneBackdrop } from './LaneBackdrop';

/** 캔버스 아래 줄의 확대, 축소, 화면 맞춤이 부르는 동작 */
export interface ArchCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
}

export interface ArchCanvasProps {
  ref?: Ref<ArchCanvasHandle>;
  spec: ArchSpec;
  simResult: SimResult;
  positions: Record<string, LayoutPosition>;
  layoutDirection: LayoutDirection;
  selectedNodeId: string | null;
  layoutVersion: number;
  onSelectNode: (nodeId: string | null) => void;
  onToggleKill: (nodeId: string) => void;
  onUpdateNodePosition: (nodeId: string, pos: LayoutPosition) => void;
  onDirectionChange: (nextDirection: LayoutDirection, manual?: boolean) => void;
  onConnectNodes: (sourceId: string, targetId: string) => void;
  /** 상태가 번지는 순서. 부품 id마다 지연 시간(ms). 없으면 0. */
  waveDelays?: Readonly<Record<string, number>>;
  /** 방금 추가되거나 바뀐 부품. 테두리만 한 번 밝아진다. */
  flashNodeIds?: readonly string[];
}

const nodeTypes: NodeTypes = {
  archNode: ArchNodeCard,
};

const edgeTypes: EdgeTypes = {
  flow: FlowEdge,
};

const proOptions = { hideAttribution: true };
const connectionLineStyle = { stroke: 'var(--color-solid)', strokeWidth: 2 };
const ORIGIN: Point = { x: 0, y: 0 };
const ariaLabelConfig = {
  'node.a11yDescription.default': 'Enter나 Space로 고르고, 고른 뒤 방향키로 옮깁니다.',
  'node.a11yDescription.ariaLiveMessage': () => '부품을 옮겼습니다.',
};

const nodeIdAt = (el: EventTarget | null): string | null =>
  (el instanceof Element && el.closest<HTMLElement>('.react-flow__node')?.dataset.id) || null;

const selectPanZoom = (s: { panZoom: { syncViewport: (vp: Viewport) => void } | null }) => s.panZoom;

function ArchCanvasInner({
  ref,
  spec,
  simResult,
  positions,
  layoutDirection,
  selectedNodeId,
  layoutVersion,
  onSelectNode,
  onToggleKill,
  onUpdateNodePosition,
  onDirectionChange,
  onConnectNodes,
  waveDelays,
  flashNodeIds,
}: ArchCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panZoom = useOptionsStore(selectPanZoom);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const layout = useMemo(() => computeLaneLayout(spec, layoutDirection), [spec, layoutDirection]);
  // 화면 맞춤 때 캔버스 왼쪽 위 모서리의 좌표. 칸 제목을 그 자리에 붙인다.
  const [origin, setOrigin] = useState<Point>(ORIGIN);

  const [scene] = useState(() => createCanvasScene({ spec, layout, positions }));
  scene.current = { spec, layout, positions };

  const latestRef = useRef({ layout, positions, canvasSize, selectedNodeId, viewport, panZoom });
  latestRef.current = { layout, positions, canvasSize, selectedNodeId, viewport, panZoom };

  // True while a node drag, pan, pinch or wheel gesture is running. Kept in a ref so that
  // starting or ending a gesture does not itself re-render the canvas.
  const interactingRef = useRef(false);
  const measureRef = useRef<(() => void) | null>(null);

  const prevSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const prevDirRef = useRef<LayoutDirection>(layoutDirection);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      // iPad Safari resizes the page when its toolbar collapses; never re-layout mid-gesture.
      // endInteraction() measures again.
      if (interactingRef.current) return;
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width <= 0 || height <= 0) return;
      setCanvasSize((prev) => {
        if (Math.abs(prev.width - width) < 4 && Math.abs(prev.height - height) < 4) return prev;
        return { width, height };
      });
      const nextDir = chooseLayoutDirection(width, height);
      onDirectionChange(nextDir, false);
    };

    measureRef.current = measure;
    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    window.addEventListener('orientationchange', measure);
    window.addEventListener('resize', measure);

    return () => {
      observer.disconnect();
      window.removeEventListener('orientationchange', measure);
      window.removeEventListener('resize', measure);
    };
  }, [onDirectionChange]);

  const [buildGraph] = useState(createFlowGraphBuilder);
  const { nodes, edges } = useMemo(
    () =>
      buildGraph({
        spec,
        simResult,
        positions,
        selectedNodeId,
        direction: layoutDirection,
        onToggleKill,
        onSelect: onSelectNode,
        waveDelays,
        flashNodeIds,
      }),
    [buildGraph, spec, simResult, positions, selectedNodeId, layoutDirection, onToggleKill, onSelectNode, waveDelays, flashNodeIds],
  );

  const [translateExtent, setTranslateExtent] = useState<CoordinateExtent>(() => computeTranslateExtent(positions));

  const refreshTranslateExtent = useCallback(() => {
    if (interactingRef.current) return;
    const { positions: curPos, canvasSize: curSize, viewport: curVp } = latestRef.current;
    const next = computeStableTranslateExtent(curPos, curVp, curSize.width, curSize.height);
    setTranslateExtent((prev) =>
      prev.every((corner, i) => corner.every((v, k) => v === next[i]![k])) ? prev : next,
    );
  }, []);

  useEffect(refreshTranslateExtent, [positions, canvasSize, viewport, refreshTranslateExtent]);

  // 끄는 동안에는 끄는 부품의 선만 따라온다. 나머지 선은 멈춘 뒤 새 자리에 맞춰 다시 잇는다.
  useEffect(() => {
    if (!interactingRef.current) scene.reroute();
  }, [scene, spec, positions, layoutDirection]);

  // 올린 부품, 키보드 초점, 고른 부품 순서로 이어진 것만 남긴다.
  const hoverRef = useRef<string | null>(null);
  const focusRef = useRef<string | null>(null);
  const syncFocus = useCallback(() => {
    if (interactingRef.current) return;
    scene.focus(hoverRef.current ?? focusRef.current ?? latestRef.current.selectedNodeId);
  }, [scene]);
  useEffect(syncFocus, [spec, selectedNodeId, syncFocus]);

  const setHover = (id: string | null) => {
    if (id === hoverRef.current) return;
    hoverRef.current = id;
    syncFocus();
  };
  const handleFocusChange = (next: EventTarget | null) => {
    focusRef.current = next instanceof Element && next.matches(':focus-visible') ? nodeIdAt(next) : null;
    syncFocus();
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    if (!(e.target instanceof Element) || !e.target.matches('.react-flow__node')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectNode(nodeIdAt(e.target));
    } else if (e.key === 'Escape' && selectedNodeId) {
      onSelectNode(null);
    }
  };

  useEffect(() => {
    const update = () => {
      if (document.hidden) containerRef.current?.setAttribute('data-page-hidden', 'true');
      else containerRef.current?.removeAttribute('data-page-hidden');
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  const startInteraction = useCallback(() => {
    interactingRef.current = true;
    containerRef.current?.setAttribute('data-interacting', 'true');
  }, []);

  const endInteraction = useCallback(() => {
    interactingRef.current = false;
    containerRef.current?.removeAttribute('data-interacting');
    refreshTranslateExtent();
    measureRef.current?.();
    scene.reroute();
    syncFocus();
  }, [refreshTranslateExtent, scene, syncFocus]);

  const fitViewport = useCallback((): Viewport => {
    const { layout: curLayout, positions: curPos, canvasSize: curSize } = latestRef.current;
    const fitted = computeFitViewport({ positions: curPos, canvasWidth: curSize.width, canvasHeight: curSize.height, layout: curLayout });
    const safe = constrainViewportToNodes(fitted, curPos, curSize.width, curSize.height);
    const corner = { x: -safe.x / safe.zoom, y: -safe.y / safe.zoom };
    setOrigin((prev) => (prev.x === corner.x && prev.y === corner.y ? prev : corner));
    return safe;
  }, []);

  const applyFittedViewport = useCallback(() => {
    const { width, height } = latestRef.current.canvasSize;
    if (width > 0 && height > 0) setViewport(fitViewport());
  }, [fitViewport]);

  // The only automatic fit. Runs on graph switch (layoutVersion), layout direction change, or a
  // settled canvas resize; positions are read from a ref so dragging can never trigger it.
  // - If the canvas narrowed in the same direction while a node is selected, pan to keep it visible.
  // - Otherwise fit all nodes, then make sure the selected node is visible.
  useEffect(() => {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return;
    const prev = prevSizeRef.current;
    prevSizeRef.current = canvasSize;
    const dirChanged = prevDirRef.current !== layoutDirection;
    prevDirRef.current = layoutDirection;

    const isInitialMeasure = prev.width === 0 || prev.height === 0;
    const narrowed = !isInitialMeasure && canvasSize.width < prev.width;
    const { positions: curPos, selectedNodeId: selId, viewport: curVp } = latestRef.current;

    if (narrowed && !dirChanged && selId && curPos[selId]) {
      const refocused = focusNodeInViewport({
        viewport: curVp,
        nodePosition: curPos[selId]!,
        positions: curPos,
        canvasWidth: canvasSize.width,
        canvasHeight: canvasSize.height,
      });
      setViewport(refocused);
      return;
    }

    const baseVp = fitViewport();
    if (selId && curPos[selId]) {
      setViewport(
        focusNodeInViewport({
          viewport: baseVp,
          nodePosition: curPos[selId]!,
          positions: curPos,
          canvasWidth: canvasSize.width,
          canvasHeight: canvasSize.height,
        }),
      );
      return;
    }
    setViewport(baseVp);
  }, [layoutVersion, canvasSize, layoutDirection, fitViewport]);

  // Also ensure a newly selected node is visible if drawer is already docked open.
  useEffect(() => {
    if (!selectedNodeId) return;
    const { positions: curPos, canvasSize: curSize, viewport: curVp } = latestRef.current;
    const pos = curPos[selectedNodeId];
    if (!pos || curSize.width <= 0 || curSize.height <= 0) return;
    const focused = focusNodeInViewport({
      viewport: curVp,
      nodePosition: pos,
      positions: curPos,
      canvasWidth: curSize.width,
      canvasHeight: curSize.height,
    });
    if (
      Math.abs(focused.x - curVp.x) > 1 ||
      Math.abs(focused.y - curVp.y) > 1 ||
      Math.abs(focused.zoom - curVp.zoom) > 0.001
    ) {
      setViewport(focused);
    }
  }, [selectedNodeId]);

  /**
   * Controlled per-frame viewport handler:
   * Clamps EVERY mousemove, touchmove, pinch, and wheel frame BEFORE DOM render so
   * >= 1 node (>= 24x24px) is ALWAYS visible on every frame with zero bounce or jitter.
   */
  const handleViewportChange = useCallback((nextViewport: Viewport) => {
    const { positions: curPos, canvasSize: curSize, viewport: prevVp, panZoom: pz } = latestRef.current;
    if (curSize.width <= 0 || curSize.height <= 0) {
      setViewport(nextViewport);
      return;
    }

    const clamped = constrainViewportToNodes(nextViewport, curPos, curSize.width, curSize.height);
    const wasClamped =
      Math.abs(clamped.x - nextViewport.x) > 0.01 ||
      Math.abs(clamped.y - nextViewport.y) > 0.01 ||
      Math.abs(clamped.zoom - nextViewport.zoom) > 0.0001;

    if (wasClamped) {
      // Keep d3-zoom's internal __zoom synced synchronously when pushing against the boundary.
      pz?.syncViewport(clamped);
    }

    if (
      Math.abs(clamped.x - prevVp.x) < 0.01 &&
      Math.abs(clamped.y - prevVp.y) < 0.01 &&
      Math.abs(clamped.zoom - prevVp.zoom) < 0.0001
    ) {
      return;
    }

    latestRef.current.viewport = clamped;
    setViewport(clamped);
  }, []);

  const zoomBy = useCallback((k: number) => {
    const { viewport: vp, canvasSize: size } = latestRef.current;
    const zoom = Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, vp.zoom * k));
    const r = zoom / vp.zoom;
    handleViewportChange({ x: size.width / 2 - (size.width / 2 - vp.x) * r, y: size.height / 2 - (size.height / 2 - vp.y) * r, zoom });
  }, [handleViewportChange]);
  useImperativeHandle(ref, () => ({ zoomIn: () => zoomBy(1.2), zoomOut: () => zoomBy(1 / 1.2), fit: applyFittedViewport }), [zoomBy, applyFittedViewport]);

  const handleNodesChange: OnNodesChange<ArchFlowNode> = useCallback(
    (changes) => {
      const updated = changes.applyTo(nodes);
      for (const n of updated) {
        const prev = positions[n.id];
        if (!prev || prev.x !== n.position.x || prev.y !== n.position.y) {
          onUpdateNodePosition(n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) });
        }
      }
    },
    [nodes, positions, onUpdateNodePosition],
  );

  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      const from = spec.nodes.find((n) => n.id === c.source);
      const to = spec.nodes.find((n) => n.id === c.target);
      return Boolean(from && to && from.id !== to.id && canLink(from.type, to.type) && !spec.edges.some((e) => e.source === from.id && e.target === to.id));
    },
    [spec],
  );

  return (
    <div
      ref={containerRef}
      className="arch-canvas relative h-full w-full min-h-0 min-w-0 overflow-hidden bg-bg"
      style={{ '--inv': Math.max(1, Math.round(100 / viewport.zoom) / 100) } as CSSProperties}
      data-testid="arch-canvas"
      data-layout-direction={layoutDirection}
      onPointerOver={(e: PointerEvent) => e.pointerType === 'mouse' && setHover(nodeIdAt(e.target))}
      onPointerLeave={() => setHover(null)}
      onFocus={(e) => handleFocusChange(e.target)}
      onBlur={(e) => handleFocusChange(e.relatedTarget)}
      onKeyDown={handleKeyDown}
    >
      <CanvasSceneContext value={scene}>
        <ReactFlow<ArchFlowNode, ArchFlowEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          viewport={viewport}
          onViewportChange={handleViewportChange}
          onNodesChange={handleNodesChange}
          onNodeDragStart={startInteraction}
          onNodeDragStop={endInteraction}
          onMoveStart={startInteraction}
          onMoveEnd={endInteraction}
          onPaneClick={() => onSelectNode(null)}
          onlyRenderVisibleElements={false}
          minZoom={CANVAS_MIN_ZOOM}
          maxZoom={CANVAS_MAX_ZOOM}
          translateExtent={translateExtent}
          nodesConnectable
          edgesFocusable={false}
          isValidConnection={isValidConnection}
          onConnect={(c) => onConnectNodes(c.source, c.target)}
          connectionLineStyle={connectionLineStyle}
          connectionRadius={36}
          deleteKeyCode={null}
          elementsSelectable
          ariaLabelConfig={ariaLabelConfig}
          proOptions={proOptions}
          className="dark"
        >
          <LaneBackdrop layout={layout} origin={origin} zoom={viewport.zoom} />
        </ReactFlow>
      </CanvasSceneContext>
    </div>
  );
}

export function ArchCanvas(props: ArchCanvasProps) {
  return (
    <ReactFlowProvider>
      <ArchCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
