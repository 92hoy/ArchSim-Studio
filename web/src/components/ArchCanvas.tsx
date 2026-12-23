import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  type NodeTypes,
  type OnMove,
  type OnNodesChange,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type Viewport,
} from '@xyflow/react';
import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { ArrowDownUp, ArrowLeftRight, Maximize2, RotateCcw } from 'lucide-react';
import {
  type ArchFlowNode,
  buildFlowGraph,
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_ZOOM,
  chooseLayoutDirection,
  clampViewportForVisibility,
  computeTranslateExtent,
  type LayoutDirection,
  type LayoutPosition,
} from '../lib/layout';
import { prefersReducedMotion } from '../lib/useViewport';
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

const FIT_VIEW_OPTIONS = {
  padding: 0.16,
  minZoom: CANVAS_MIN_ZOOM,
  maxZoom: CANVAS_MAX_ZOOM,
} as const;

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
  const { fitView, setViewport } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [resizeTick, setResizeTick] = useState(0);

  const latestRef = useRef({ positions, canvasSize });
  latestRef.current = { positions, canvasSize };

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
      onDirectionChange(nextDir, false);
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

  const translateExtent = useMemo(() => computeTranslateExtent(positions), [positions]);

  const runFitView = useCallback(
    (animate: boolean) => {
      const duration = animate && !prefersReducedMotion() ? 200 : 0;
      void fitView({
        ...FIT_VIEW_OPTIONS,
        duration,
      });
    },
    [fitView],
  );

  // Reframe graph cleanly on initialization, preset/layout changes, and container resizes.
  useEffect(() => {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return;
    const frame = window.requestAnimationFrame(() => {
      runFitView(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [nodesInitialized, layoutVersion, layoutDirection, resizeTick, runFitView, canvasSize.width, canvasSize.height]);

  const enforceNodeVisibility = useCallback(
    (viewport: Viewport) => {
      const { positions: curPos, canvasSize: curSize } = latestRef.current;
      if (curSize.width <= 0 || curSize.height <= 0) return;
      const clamped = clampViewportForVisibility(viewport, curPos, curSize.width, curSize.height);
      if (clamped) {
        void setViewport(clamped, { duration: 0 });
      }
    },
    [setViewport],
  );

  const handleMoveEnd: OnMove = useCallback(
    (_event, viewport) => {
      enforceNodeVisibility(viewport);
    },
    [enforceNodeVisibility],
  );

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
        onNodesChange={handleNodesChange}
        onNodeClick={(_event, node) => onSelectNode(node.id)}
        onPaneClick={() => onSelectNode(null)}
        onMoveEnd={handleMoveEnd}
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
        onlyRenderVisibleElements={false}
        minZoom={CANVAS_MIN_ZOOM}
        maxZoom={CANVAS_MAX_ZOOM}
        translateExtent={translateExtent}
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: true }}
        className="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#1b2636" />
        <Controls position="bottom-left" showInteractive={false} showFitView={false} />

        {/* Compact Top-Left Direction Switch + Legend */}
        <Panel position="top-left" className="!m-2.5 flex items-center gap-2">
          <div
            role="group"
            aria-label="레이아웃 방향"
            className="inline-flex items-center rounded-xl border border-slate-800 bg-[#0d141f]/95 p-0.5 shadow-sm backdrop-blur"
          >
            <button
              type="button"
              data-testid="layout-dir-lr"
              aria-pressed={layoutDirection === 'LR'}
              onClick={() => onDirectionChange('LR', true)}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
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
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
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

          {canvasSize.width >= 600 && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-800/90 bg-[#0d141f]/90 px-3 py-2 text-[11px] text-slate-300 backdrop-blur">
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
        <Panel position="bottom-right" className="!m-2.5 flex items-center gap-2">
          <button
            type="button"
            data-testid="canvas-fit-view"
            onClick={() => runFitView(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700/90 bg-[#0e1520]/95 px-3.5 py-2 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur transition-colors hover:border-sky-500/60 hover:bg-[#152030]"
          >
            <Maximize2 className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span>화면 맞춤</span>
          </button>

          <button
            type="button"
            data-testid="canvas-reset-killed"
            onClick={onResetKilled}
            disabled={killedCount === 0}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-lg backdrop-blur transition-colors ${
              killedCount > 0
                ? 'border-emerald-500/50 bg-emerald-500/18 text-emerald-100 hover:bg-emerald-500/28'
                : 'border-slate-800 bg-[#0e1520]/85 text-slate-500 disabled:cursor-not-allowed'
            }`}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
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
