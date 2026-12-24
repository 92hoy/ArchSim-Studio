import { type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  type Connection,
  type CoordinateExtent,
  type Edge,
  type EdgeTypes,
  type NodeTypes,
  type OnNodesChange,
  ReactFlow,
  ReactFlowProvider,
  SmoothStepEdge,
  useOptionsStore,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { canLink } from '../lib/edit';
import {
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
  smoothstep: SmoothStepEdge,
};

const proOptions = { hideAttribution: true };
const connectionLineStyle = { stroke: 'var(--color-solid)', strokeWidth: 3 };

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
}: ArchCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panZoom = useOptionsStore(selectPanZoom);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });

  const latestRef = useRef({ positions, canvasSize, selectedNodeId, viewport, panZoom });
  latestRef.current = { positions, canvasSize, selectedNodeId, viewport, panZoom };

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
      }),
    [buildGraph, spec, simResult, positions, selectedNodeId, layoutDirection, onToggleKill, onSelectNode],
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

  const startInteraction = useCallback(() => {
    interactingRef.current = true;
    containerRef.current?.setAttribute('data-interacting', 'true');
  }, []);

  const endInteraction = useCallback(() => {
    interactingRef.current = false;
    containerRef.current?.removeAttribute('data-interacting');
    refreshTranslateExtent();
    measureRef.current?.();
  }, [refreshTranslateExtent]);

  const applyFittedViewport = useCallback(() => {
    const { positions: curPos, canvasSize: curSize } = latestRef.current;
    if (curSize.width <= 0 || curSize.height <= 0) return;
    const fitted = computeFitViewport({
      positions: curPos,
      canvasWidth: curSize.width,
      canvasHeight: curSize.height,
    });
    const safe = constrainViewportToNodes(fitted, curPos, curSize.width, curSize.height);
    setViewport(safe);
  }, []);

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

    const fitted = computeFitViewport({
      positions: curPos,
      canvasWidth: canvasSize.width,
      canvasHeight: canvasSize.height,
    });
    const baseVp = constrainViewportToNodes(fitted, curPos, canvasSize.width, canvasSize.height);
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
  }, [layoutVersion, canvasSize, layoutDirection]);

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
      className="relative h-full w-full min-h-0 min-w-0 overflow-hidden bg-sheet"
      data-testid="arch-canvas"
      data-layout-direction={layoutDirection}
    >
      <ReactFlow<ArchFlowNode>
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
        onNodeClick={(_event, node) => onSelectNode(node.id)}
        onPaneClick={() => onSelectNode(null)}
        onlyRenderVisibleElements={false}
        minZoom={CANVAS_MIN_ZOOM}
        maxZoom={CANVAS_MAX_ZOOM}
        translateExtent={translateExtent}
        nodesConnectable
        isValidConnection={isValidConnection}
        onConnect={(c) => onConnectNodes(c.source, c.target)}
        connectionLineStyle={connectionLineStyle}
        connectionRadius={36}
        deleteKeyCode={null}
        elementsSelectable
        proOptions={proOptions}
        className="dark"
      >
        <Background variant={BackgroundVariant.Lines} gap={32} color="var(--color-line)" bgColor="var(--color-bg)" />
      </ReactFlow>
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
