import { useCallback, useEffect, useMemo } from 'react';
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
import { LayoutGrid, RotateCcw } from 'lucide-react';
import {
  type ArchFlowNode,
  buildFlowGraph,
  type LayoutPosition,
  NODE_STYLES,
} from '../lib/layout';
import { ArchNodeCard } from './ArchNodeCard';

interface ArchCanvasProps {
  spec: ArchSpec;
  simResult: SimResult;
  positions: Record<string, LayoutPosition>;
  selectedNodeId: string | null;
  killedCount: number;
  layoutVersion: number;
  onSelectNode: (nodeId: string | null) => void;
  onToggleKill: (nodeId: string) => void;
  onResetKilled: () => void;
  onUpdateNodePosition: (nodeId: string, pos: LayoutPosition) => void;
  onAutoLayout: () => void;
}

const nodeTypes: NodeTypes = {
  archNode: ArchNodeCard,
};

function ArchCanvasInner({
  spec,
  simResult,
  positions,
  selectedNodeId,
  killedCount,
  layoutVersion,
  onSelectNode,
  onToggleKill,
  onResetKilled,
  onUpdateNodePosition,
  onAutoLayout,
}: ArchCanvasProps) {
  const { fitView } = useReactFlow();
  const nodesInitialized = useNodesInitialized();

  const { nodes, edges } = useMemo(
    () =>
      buildFlowGraph({
        spec,
        simResult,
        positions,
        selectedNodeId,
        onToggleKill,
        onSelect: (id) => onSelectNode(id),
      }),
    [spec, simResult, positions, selectedNodeId, onToggleKill, onSelectNode],
  );

  useEffect(() => {
    if (!nodesInitialized) return;
    const frame = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.14, duration: 220 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [nodesInitialized, layoutVersion, fitView]);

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
    <div className="relative h-full w-full min-h-[360px] bg-[#090d13]" data-testid="arch-canvas">
      <ReactFlow<ArchFlowNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onNodeClick={(_event, node) => onSelectNode(node.id)}
        onPaneClick={() => onSelectNode(null)}
        fitView
        fitViewOptions={{ padding: 0.14 }}
        minZoom={0.15}
        maxZoom={1.75}
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: false }}
        className="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#1e293b" />
        <Controls position="bottom-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          className="!hidden md:!block"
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

        {/* Top-left canvas toolbar */}
        <Panel position="top-left" className="!m-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAutoLayout}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#111822]/95 px-3 py-1.5 text-xs font-medium text-slate-200 shadow-sm transition-colors hover:border-sky-500/50 hover:bg-slate-800"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>자동 정렬</span>
          </button>

          {killedCount > 0 && (
            <button
              type="button"
              onClick={onResetKilled}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 shadow-sm transition-colors hover:bg-emerald-500/25"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>장애 노드 전체 복구 ({killedCount})</span>
            </button>
          )}
        </Panel>

        {/* Top-right compact legend */}
        <Panel
          position="top-right"
          className="!m-2.5 hidden sm:flex items-center gap-3 rounded-lg border border-slate-800 bg-[#0d131c]/90 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur"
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
            크리티컬 패스
          </span>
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
