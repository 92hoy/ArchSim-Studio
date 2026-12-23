import { memo } from 'react';
import { Handle, type NodeProps, Position } from '@xyflow/react';
import { AlertOctagon, AlertTriangle, Flame, Power, RotateCcw, Unplug } from 'lucide-react';
import { formatMs, formatPercent, formatTps, MQ_ENGINE_LABELS, NODE_TYPE_LABELS, TIER_LABELS } from '../lib/format';
import { type ArchFlowNode, NODE_STYLES } from '../lib/layout';
import { NodeTypeIcon } from './NodeTypeIcon';

function ArchNodeCardInner({ data, selected }: NodeProps<ArchFlowNode>) {
  const { archNode, metrics, direction, isCriticalPath, onToggleKill, onSelect } = data;
  const visual = NODE_STYLES[archNode.type];
  const isTB = direction === 'TB';
  const isKilled = metrics.killed;
  const isCascadeDown = !isKilled && metrics.down;
  const isOverloaded = !isKilled && !isCascadeDown && metrics.utilization >= 1;
  const isWarn = !isKilled && !isCascadeDown && metrics.utilization >= 0.7 && metrics.utilization < 1;
  const canKill = archNode.type !== 'client';
  const utilPct = Math.min(100, Math.max(0, metrics.utilization * 100));

  const cardBorder = isKilled
    ? 'border-rose-500/80 border-dashed bg-[#170e14]/95'
    : isCascadeDown
      ? 'border-rose-400/70 bg-[#171017]/95'
      : isOverloaded
        ? 'border-red-500/90 bg-[#1a1014]/95 shadow-[0_0_0_1px_rgba(239,68,68,0.45)]'
        : selected
          ? 'border-sky-400 bg-[#111c2b] shadow-[0_0_0_2px_rgba(56,189,248,0.35)]'
          : isCriticalPath
            ? 'border-sky-400/55 bg-[#101824]'
            : `${visual.borderClass} bg-[#0e1520]/95`;

  const barColor = isKilled
    ? 'bg-slate-600'
    : isOverloaded
      ? 'bg-red-500'
      : isWarn
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  return (
    <div
      data-testid={`arch-node-${archNode.id}`}
      data-node-type={archNode.type}
      data-killed={isKilled ? 'true' : 'false'}
      data-down={metrics.down ? 'true' : 'false'}
      data-overloaded={isOverloaded ? 'true' : 'false'}
      onClick={() => onSelect(archNode.id)}
      className={`group relative w-[240px] min-h-[148px] overflow-hidden rounded-xl border px-3 py-2.5 text-left transition-colors ${cardBorder}`}
    >
      <Handle
        type="target"
        position={isTB ? Position.Top : Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[#080c12] !bg-slate-400"
      />
      <Handle
        type="source"
        position={isTB ? Position.Bottom : Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[#080c12] !bg-slate-400"
      />

      {/* Top Row: Icon + Label + Quick Kill Toggle */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${visual.iconBgClass} ${isKilled ? 'opacity-50' : ''}`}
          >
            <NodeTypeIcon type={archNode.type} className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold leading-snug text-slate-100" title={archNode.label}>
              {archNode.label}
            </div>
            <div className="mt-0.5 truncate text-[11px] leading-tight text-slate-400">
              <span>{NODE_TYPE_LABELS[archNode.type]}</span>
              <span className="mx-1 text-slate-600">·</span>
              <span className="font-mono text-slate-200">
                {TIER_LABELS[archNode.tier]}×{archNode.replicas}
              </span>
            </div>
          </div>
        </div>

        {canKill ? (
          <button
            type="button"
            data-testid={`node-kill-btn-${archNode.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleKill(archNode.id);
            }}
            aria-label={isKilled ? `${archNode.label} 복구` : `${archNode.label} Kill`}
            aria-pressed={isKilled}
            title={isKilled ? '노드 복구' : '장애 주입 (Kill)'}
            className={`nodrag nopan inline-flex h-[44px] min-w-[56px] shrink-0 items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold transition-colors ${
              isKilled
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-slate-700 bg-slate-800/90 text-slate-200 hover:border-rose-500/60 hover:bg-rose-500/15 hover:text-rose-100'
            }`}
          >
            {isKilled ? (
              <>
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>복구</span>
              </>
            ) : (
              <>
                <Power className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Kill</span>
              </>
            )}
          </button>
        ) : (
          <span className="inline-flex h-[28px] shrink-0 items-center rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 text-[11px] font-medium text-sky-300">
            진입점
          </span>
        )}
      </div>

      {/* Status Badges (in-flow flex row so badges never overlap card text) */}
      <div className="mt-2 flex min-h-[24px] flex-wrap items-center gap-1">
        {isKilled && (
          <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-rose-200">
            <AlertOctagon className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>중단됨 (Kill)</span>
          </span>
        )}
        {isCascadeDown && (
          <span className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-rose-300">
            <Unplug className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>연쇄 다운</span>
          </span>
        )}
        {isOverloaded && (
          <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-red-200">
            <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>과부하</span>
          </span>
        )}
        {metrics.spof && (
          <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-amber-200">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>SPOF</span>
          </span>
        )}
        {isCriticalPath && !isKilled && !isCascadeDown && (
          <span className="inline-flex items-center rounded border border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium leading-none text-sky-300">
            크리티컬
          </span>
        )}
        {archNode.type === 'mq' && (
          <span className="inline-flex items-center rounded border border-orange-500/30 bg-orange-500/15 px-1.5 py-0.5 text-[11px] font-medium leading-none text-orange-200">
            {MQ_ENGINE_LABELS[archNode.meta.engine]}
          </span>
        )}
      </div>

      {/* Saturation Bar & Metrics */}
      {archNode.type !== 'client' ? (
        <div className="mt-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="shrink-0 text-slate-300">
              포화{' '}
              <strong className={isOverloaded ? 'text-red-300' : isWarn ? 'text-amber-300' : 'text-slate-100'}>
                {isKilled ? '0%' : formatPercent(metrics.utilization, 0)}
              </strong>
            </span>
            <span className="min-w-0 truncate text-slate-400">
              {formatTps(metrics.inflowTps)} TPS · {formatMs(metrics.latencyMs)}
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
            role="progressbar"
            aria-label={`${archNode.label} 포화도`}
            aria-valuenow={Math.round(metrics.utilization * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={`h-full rounded-full transition-all duration-150 ${barColor}`} style={{ width: `${utilPct}%` }} />
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-300 tabular-nums">
          <span>유입 트래픽</span>
          <span className="truncate font-semibold text-sky-300">{formatTps(metrics.inflowTps)} req/s</span>
        </div>
      )}
    </div>
  );
}

export const ArchNodeCard = memo(ArchNodeCardInner);
