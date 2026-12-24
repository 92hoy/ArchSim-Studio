import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  type Connection,
  type CoordinateExtent,
  type Edge,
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
import '@xyflow/react/dist/style.css';
import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { ArrowDownUp, ArrowLeftRight, Maximize2, Plus, RotateCcw, Undo2 } from 'lucide-react';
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
import { Tip } from './ui';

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
  onConnectNodes: (sourceId: string, targetId: string) => void;
  onAddNode: () => void;
  canUndo: boolean;
  onUndo: () => void;
}

const nodeTypes: NodeTypes = {
  archNode: ArchNodeCard,
};

const edgeTypes: EdgeTypes = {
  smoothstep: SmoothStepEdge,
};

const proOptions = { hideAttribution: true };
const toolClass = 'inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-panel px-3 text-xs font-semibold text-slate-100 hover:bg-raised disabled:text-slate-600 disabled:hover:bg-panel';
const connectionLineStyle = { stroke: '#ffd54a', strokeWidth: 3 };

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
  onConnectNodes,
  onAddNode,
  canUndo,
  onUndo,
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

  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      const from = spec.nodes.find((n) => n.id === c.source);
      const to = spec.nodes.find((n) => n.id === c.target);
      return Boolean(from && to && from.id !== to.id && canLink(from.type, to.type) && !spec.edges.some((e) => e.source === from.id && e.target === to.id));
    },
    [spec],
  );

  const isNarrowCanvas = canvasSize.width > 0 && canvasSize.width < 520;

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
        <Background variant={BackgroundVariant.Lines} gap={32} color="#1f4e8c" bgColor="#164078" />
        <Controls position="bottom-left" showInteractive={false} showFitView={false} />

        <Panel position="top-left" className="!m-2 flex items-center gap-1.5 lg:!m-3">
          <Tip text="서버, 캐시, 큐 같은 부품을 설계도에 넣습니다. 부품 옆의 점을 끌면 서로 이을 수 있습니다." align="start">
            <button type="button" data-testid="canvas-add-node" onClick={onAddNode} className={toolClass}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              부품 추가
            </button>
          </Tip>
          <Tip text="마지막 변경 취소 (Ctrl 또는 ⌘ + Z)">
            <button type="button" data-testid="canvas-undo" onClick={onUndo} disabled={!canUndo} aria-label="되돌리기" className={toolClass}>
              <Undo2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tip>
          <Tip text={layoutDirection === 'LR' ? '위에서 아래로 정렬' : '왼쪽에서 오른쪽으로 정렬'}>
            <button
              type="button"
              data-testid="layout-dir-toggle"
              onClick={() => onDirectionChange(layoutDirection === 'LR' ? 'TB' : 'LR', true)}
              aria-label={layoutDirection === 'LR' ? '위에서 아래로 정렬' : '왼쪽에서 오른쪽으로 정렬'}
              className={toolClass}
            >
              {layoutDirection === 'LR' ? <ArrowDownUp className="h-4 w-4" aria-hidden="true" /> : <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />}
            </button>
          </Tip>
        </Panel>

        {canvasSize.width >= 640 && (
          <Panel position="top-right" className="!m-3 flex items-center gap-4 rounded-lg bg-panel px-3 py-2 text-2xs text-slate-200">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-[3px] w-5 bg-chalk" />
              가장 오래 걸리는 경로
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 border-t-2 border-dashed border-orange-300" />
              나중에 처리(비동기)
            </span>
          </Panel>
        )}

        {/* Always-Visible Bottom-Right Action Buttons: [화면 맞춤] [장애 초기화] */}
        <Panel
          position="bottom-right"
          className={`!m-2 flex ${isNarrowCanvas ? 'flex-col items-end gap-1.5' : 'items-center gap-2'}`}
        >
          <button
            type="button"
            data-testid="canvas-fit-view"
            onClick={applyFittedViewport}
            className={toolClass}
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            <span>화면 맞춤</span>
          </button>

          <button
            type="button"
            data-testid="canvas-reset-killed"
            onClick={onResetKilled}
            disabled={killedCount === 0}
            className={killedCount > 0 ? `${toolClass} !border-chalk !bg-chalk !text-ink` : toolClass}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{killedCount > 0 ? `꺼진 부품 ${killedCount}개 켜기` : '모두 켜기'}</span>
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
