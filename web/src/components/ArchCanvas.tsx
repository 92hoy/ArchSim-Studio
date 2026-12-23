import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  type NodeTypes,
  type OnNodesChange,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
} from '@xyflow/react';
import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { LayoutGrid, Maximize2, RotateCcw } from 'lucide-react';
import {
  type ArchFlowNode,
  buildFlowGraph,
  chooseLayoutDirection,
  computeReadableViewport,
  type LayoutDirection,
  type LayoutPosition,
  NODE_STYLES,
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
  onAutoLayout: () => void;
  onDirectionChange: (nextDirection: LayoutDirection) => void;
}

const nodeTypes: NodeTypes = {
  archNode: ArchNodeCard,
};

const MINIMAP_MIN_CANVAS_WIDTH = 640;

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
  onAutoLayout,
  onDirectionChange,
}: ArchCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { setViewport } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [resizeTick, setResizeTick] = useState(0);

  // Keep latest spec & positions in refs so dragging a node does not re-trigger auto-framing.
  const latestRef = useRef({ spec, positions, layoutDirection, canvasSize });
  latestRef.current = { spec, positions, layoutDirection, canvasSize };

  // Measure actual canvas container dimensions & react to resize / orientation changes.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width <= 0 || height <= 0) return;
      setCanvasSize((prev) => {
        if (Math.abs(prev.width - width) < 4 && Math.abs(prev.height - height) < 4) return prev;
        setResizeTick((t) => t + 1);
        return { width, height };
      });
      const nextDir = chooseLayoutDirection(width, height);
      onDirectionChange(nextDir);
    };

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

  const { nodes, edges } = useMemo(
    () =>
      buildFlowGraph({
        spec,
        simResult,
        positions,
        selectedNodeId,
        direction: layoutDirection,
        onToggleKill,
        onSelect: (id) => onSelectNode(id),
      }),
    [spec, simResult, positions, selectedNodeId, layoutDirection, onToggleKill, onSelectNode],
  );

  const applyReadableViewport = useCallback(
    (duration = 0) => {
      const { spec: curSpec, positions: curPositions, layoutDirection: curDir, canvasSize: curSize } = latestRef.current;
      if (curSize.width <= 0 || curSize.height <= 0) return;
      const vp = computeReadableViewport({
        spec: curSpec,
        positions: curPositions,
        canvasWidth: curSize.width,
        canvasHeight: curSize.height,
        direction: curDir,
      });
      void setViewport(vp, { duration });
    },
    [setViewport],
  );

  // Apply readable initial / re-laid-out / resized viewport so nodes stay >=11px text & >=44px Kill targets.
  useEffect(() => {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return;
    const frame = window.requestAnimationFrame(() => {
      applyReadableViewport(0);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [nodesInitialized, layoutVersion, layoutDirection, resizeTick, applyReadableViewport]);

  const handleFitOverview = useCallback(() => {
    const { spec: curSpec, positions: curPositions, layoutDirection: curDir, canvasSize: curSize } = latestRef.current;
    if (curSize.width <= 0 || curSize.height <= 0) return;
    const vp = computeReadableViewport({
      spec: curSpec,
      positions: curPositions,
      canvasWidth: curSize.width,
      canvasHeight: curSize.height,
      direction: curDir,
      minReadableZoom: 0.15,
    });
    void setViewport(vp, { duration: 220 });
  }, [setViewport]);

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

  const showMiniMap = canvasSize.width >= MINIMAP_MIN_CANVAS_WIDTH;

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full min-h-[360px] bg-[#090d13]"
      data-testid="arch-canvas"
      data-layout-direction={layoutDirection}
    >
      <ReactFlow<ArchFlowNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onNodeClick={(_event, node) => onSelectNode(node.id)}
        onPaneClick={() => onSelectNode(null)}
        minZoom={0.15}
        maxZoom={1.75}
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: false }}
        className="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#1e293b" />
        <Controls position="bottom-left" showInteractive={false} />
        {showMiniMap && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeColor={(node) => {
              const d = node.data as ArchFlowNode['data'] | undefined;
              if (!d) return '#475569';
              if (d.metrics.killed || d.metrics.down) return '#f43f5e';
              if (d.metrics.utilization >= 1) return '#ef4444';
              return NODE_STYLES[d.archNode.type].accentHex;
            }}
            maskColor="rgba(9, 13, 19, 0.72)"
          />
        )}

        {/* Top-left canvas toolbar (44px touch targets) */}
        <Panel position="top-left" className="!m-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="canvas-auto-layout"
            onClick={onAutoLayout}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#111822]/95 px-3 py-1.5 text-xs font-medium text-slate-200 shadow-sm transition-colors hover:border-sky-500/50 hover:bg-slate-800"
          >
            <LayoutGrid className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span>자동 정렬</span>
          </button>

          <button
            type="button"
            data-testid="canvas-fit-overview"
            onClick={handleFitOverview}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#111822]/95 px-3 py-1.5 text-xs font-medium text-slate-200 shadow-sm transition-colors hover:border-sky-500/50 hover:bg-slate-800"
          >
            <Maximize2 className="h-4 w-4 text-slate-300" aria-hidden="true" />
            <span>전체 보기</span>
          </button>

          {killedCount > 0 && (
            <button
              type="button"
              onClick={onResetKilled}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 shadow-sm transition-colors hover:bg-emerald-500/25"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>전체 복구 ({killedCount})</span>
            </button>
          )}
        </Panel>

        {/* Top-right compact legend (only when canvas has room) */}
        {canvasSize.width >= 540 && (
          <Panel
            position="top-right"
            className="!m-2 flex items-center gap-3 rounded-xl border border-slate-800 bg-[#0d131c]/90 px-3 py-2 text-xs text-slate-300 backdrop-blur"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-slate-400" />
              sync
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-orange-400" />
              async
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-sky-400" />
              크리티컬
            </span>
          </Panel>
        )}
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
