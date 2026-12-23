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
    ? 'border-rose-500/80 border-dashed bg-[#160f14]/95'
    : isCascadeDown
      ? 'border-rose-400/70 bg-[#171117]/95'
      : isOverloaded
        ? 'border-red-500/90 bg-[#1a1114]/95 shadow-[0_0_0_1px_rgba(239,68,68,0.45)]'
        : selected
          ? 'border-sky-400 bg-[#121c29] shadow-[0_0_0_2px_rgba(56,189,248,0.35)]'
          : isCriticalPath
            ? 'border-sky-400/60 bg-[#111925]'
            : `${visual.borderClass} bg-[#0f1621]/95`;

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
      className={`group relative w-[248px] rounded-xl border px-3 py-2.5 text-left transition-colors ${cardBorder}`}
    >
      <Handle
        type="target"
        position={isTB ? Position.Top : Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[#090d13] !bg-slate-400"
      />
      <Handle
        type="source"
        position={isTB ? Position.Bottom : Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[#090d13] !bg-slate-400"
      />

      {/* Top Row: Icon + Label + Touch-Friendly (>=44px) Kill Button */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${visual.iconBgClass} ${isKilled ? 'opacity-50' : ''}`}
          >
            <NodeTypeIcon type={archNode.type} className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold leading-tight text-slate-100" title={archNode.label}>
              {archNode.label}
            </div>
            <div className="mt-0.5 truncate text-xs leading-tight text-slate-300">
              <span className="text-slate-400">{NODE_TYPE_LABELS[archNode.type]}</span>
              <span className="mx-1 text-slate-500">·</span>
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
            className={`nodrag nopan inline-flex h-[46px] min-w-[58px] shrink-0 items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold transition-colors ${
              isKilled
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-slate-700 bg-slate-800/85 text-slate-200 hover:border-rose-500/60 hover:bg-rose-500/15 hover:text-rose-100'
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
          <span className="inline-flex h-[32px] shrink-0 items-center rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 text-xs font-medium text-sky-300">
            진입점
          </span>
        )}
      </div>

      {/* Status Badges (Icon + Text >=12px for readability & colorblind accessibility) */}
      <div className="mt-2 flex min-h-[24px] flex-wrap items-center gap-1">
        {isKilled && (
          <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/20 px-1.5 py-0.5 text-xs font-semibold text-rose-200">
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            중단됨 (Kill)
          </span>
        )}
        {isCascadeDown && (
          <span className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-xs font-semibold text-rose-300">
            <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
            연쇄 다운
          </span>
        )}
        {isOverloaded && (
          <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/20 px-1.5 py-0.5 text-xs font-semibold text-red-200">
            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            과부하
          </span>
        )}
        {metrics.spof && (
          <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 text-xs font-semibold text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            SPOF
          </span>
        )}
        {isCriticalPath && !isKilled && !isCascadeDown && (
          <span className="inline-flex items-center rounded border border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 text-xs font-medium text-sky-300">
            크리티컬
          </span>
        )}
        {archNode.type === 'mq' && (
          <span className="inline-flex items-center rounded border border-orange-500/30 bg-orange-500/15 px-1.5 py-0.5 text-xs font-medium text-orange-200">
            {MQ_ENGINE_LABELS[archNode.meta.engine]}
          </span>
        )}
      </div>

      {/* Saturation Bar & Metrics */}
      {archNode.type !== 'client' ? (
        <div className="mt-2 space-y-1.5">
          <div className="flex items-center justify-between gap-1 text-xs tabular-nums">
            <span className="text-slate-300">
              포화{' '}
              <strong className={isOverloaded ? 'text-red-300' : isWarn ? 'text-amber-300' : 'text-slate-100'}>
                {isKilled ? '0%' : formatPercent(metrics.utilization, 0)}
              </strong>
            </span>
            <span className="truncate text-slate-300">
              {formatTps(metrics.inflowTps)} TPS · {formatMs(metrics.latencyMs)}
            </span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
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
        <div className="mt-2 flex items-center justify-between text-xs text-slate-300 tabular-nums">
          <span>유입 트래픽</span>
          <span className="font-semibold text-sky-300">{formatTps(metrics.inflowTps)} req/s</span>
        </div>
      )}
    </div>
  );
}

export const ArchNodeCard = memo(ArchNodeCardInner);
