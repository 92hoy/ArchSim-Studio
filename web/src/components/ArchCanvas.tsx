import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  type CoordinateExtent,
  type EdgeTypes,
  type NodeTypes,
  type OnNodesChange,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  SmoothStepEdge,
  useOptionsStore,
  type Viewport,
} from '@xyflow/react';
import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { ArrowDownUp, ArrowLeftRight, Maximize2, RotateCcw } from 'lucide-react';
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

interface ArchCanvasProps {
  spec: ArchSpec;
  simResult: SimResult;
  positions: Record<string, LayoutPosition>;
  layoutDirection: LayoutDirection;
  selectedNodeId: string | null;
  killedCount: number;
  layoutVersion: number;
  onSelectNode: (nodeId: string | null) => void;
  onToggleKill: (nodeId: string) => void;
  onResetKilled: () => void;
  onUpdateNodePosition: (nodeId: string, pos: LayoutPosition) => void;
  onDirectionChange: (nextDirection: LayoutDirection, manual?: boolean) => void;
}

const nodeTypes: NodeTypes = {
  archNode: ArchNodeCard,
};

const edgeTypes: EdgeTypes = {
  smoothstep: SmoothStepEdge,
};

const proOptions = { hideAttribution: true };

const selectPanZoom = (s: { panZoom: { syncViewport: (vp: Viewport) => void } | null }) => s.panZoom;

function ArchCanvasInner({
  spec,
  simResult,
  positions,
  layoutDirection,
  selectedNodeId,
  killedCount,
  layoutVersion,
  onSelectNode,
  onToggleKill,
  onResetKilled,
  onUpdateNodePosition,
  onDirectionChange,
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

  const isNarrowCanvas = canvasSize.width > 0 && canvasSize.width < 520;

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full min-h-0 min-w-0 overflow-hidden bg-[#080c12]"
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
        nodesConnectable={false}
        elementsSelectable
        proOptions={proOptions}
        className="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#1b2636" />
        <Controls position="bottom-left" showInteractive={false} showFitView={false} />

        {/* Compact Top-Left Direction Switch + Legend */}
        <Panel position="top-left" className="!m-2 flex items-center gap-2">
          <div
            role="group"
            aria-label="레이아웃 방향"
            className="inline-flex items-center rounded-xl border border-slate-800 bg-[#0d141f] p-0.5 shadow-sm"
          >
            <button
              type="button"
              data-testid="layout-dir-lr"
              aria-pressed={layoutDirection === 'LR'}
              onClick={() => onDirectionChange('LR', true)}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors ${
                layoutDirection === 'LR'
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="좌→우 레이아웃"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>LR</span>
            </button>
            <button
              type="button"
              data-testid="layout-dir-tb"
              aria-pressed={layoutDirection === 'TB'}
              onClick={() => onDirectionChange('TB', true)}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors ${
                layoutDirection === 'TB'
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="위→아래 레이아웃"
            >
              <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TB</span>
            </button>
          </div>

          {canvasSize.width >= 760 && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-800/90 bg-[#0d141f] px-3 py-2 text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 bg-slate-400" />
                sync
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 border-t-2 border-dashed border-orange-400" />
                async
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 bg-sky-400" />
                크리티컬
              </span>
            </div>
          )}
        </Panel>

        {/* Always-Visible Bottom-Right Action Buttons: [화면 맞춤] [장애 초기화] */}
        <Panel
          position="bottom-right"
          className={`!m-2 flex ${isNarrowCanvas ? 'flex-col items-end gap-1.5' : 'items-center gap-2'}`}
        >
          <button
            type="button"
            data-testid="canvas-fit-view"
            onClick={applyFittedViewport}
            className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-700/90 bg-[#0e1520] font-semibold text-slate-100 shadow-lg transition-colors hover:border-sky-500/60 hover:bg-[#152030] ${
              isNarrowCanvas ? 'min-h-[40px] px-2.5 py-1.5 text-[11px]' : 'min-h-[44px] px-3.5 py-2 text-xs'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>화면 맞춤</span>
          </button>

          <button
            type="button"
            data-testid="canvas-reset-killed"
            onClick={onResetKilled}
            disabled={killedCount === 0}
            className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold shadow-lg transition-colors ${
              isNarrowCanvas ? 'min-h-[40px] px-2.5 py-1.5 text-[11px]' : 'min-h-[44px] px-3.5 py-2 text-xs'
            } ${
              killedCount > 0
                ? 'border-emerald-500/50 bg-emerald-500/18 text-emerald-100 hover:bg-emerald-500/28'
                : 'border-slate-800 bg-[#0e1520] text-slate-500 disabled:cursor-not-allowed'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{killedCount > 0 ? `장애 초기화 (${killedCount})` : '장애 초기화'}</span>
          </button>
        </Panel>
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
