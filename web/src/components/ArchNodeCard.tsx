import { memo } from 'react';
import { Handle, type NodeProps, Position, useViewportStore } from '@xyflow/react';
import { AlertOctagon, AlertTriangle, Flame, Power, RotateCcw, Unplug } from 'lucide-react';
import { formatMs, formatPercent, formatTps, MQ_ENGINE_LABELS, NODE_TYPE_LABELS, TIER_LABELS } from '../lib/format';
import { type ArchFlowNode, getZoomTier, NODE_STYLES, type ZoomTier } from '../lib/layout';
import { NodeTypeIcon } from './NodeTypeIcon';

const zoomTierSelector = (state: { transform: [number, number, number] }): ZoomTier =>
  getZoomTier(state.transform[2]);

function ArchNodeCardInner({ data, selected }: NodeProps<ArchFlowNode>) {
  const zoomTier = useViewportStore(zoomTierSelector);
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
          ? 'border-sky-400 bg-[#111c2b] shadow-[0_0_0_2px_rgba(56,189,248,0.38)]'
          : isCriticalPath
            ? 'border-sky-400/60 bg-[#101824]'
            : `${visual.borderClass} bg-[#0e1520]/95`;

  const barColor = isKilled
    ? 'bg-slate-600'
    : isOverloaded
      ? 'bg-red-500'
      : isWarn
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  const isCompact = zoomTier !== 'detailed';

  // Primary status badge for compact overview mode
  const compactStatus = isKilled
    ? { label: '중단', cls: 'border-rose-500/50 bg-rose-500/25 text-rose-100' }
    : isCascadeDown
      ? { label: '다운', cls: 'border-rose-500/45 bg-rose-500/20 text-rose-200' }
      : isOverloaded
        ? { label: '과부하', cls: 'border-red-500/50 bg-red-500/25 text-red-100' }
        : metrics.spof
          ? { label: 'SPOF', cls: 'border-amber-400/55 bg-amber-500/25 text-amber-100' }
          : null;

  return (
    <div
      data-testid={`arch-node-${archNode.id}`}
      data-node-type={archNode.type}
      data-zoom-tier={zoomTier}
      data-killed={isKilled ? 'true' : 'false'}
      data-down={metrics.down ? 'true' : 'false'}
      data-overloaded={isOverloaded ? 'true' : 'false'}
      onClick={() => onSelect(archNode.id)}
      className={`group relative flex h-[96px] w-[248px] flex-col justify-between overflow-hidden rounded-xl border text-left transition-colors ${cardBorder} ${
        isCompact ? 'px-2.5 py-2' : 'px-2.5 py-1.5'
      }`}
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

      {isCompact ? (
        <>
          {/* Contextual Zoom: Low/Medium Zoom Overview Card (>=11px rendered label, no cramped inline Kill) */}
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${visual.iconBgClass} ${
                isKilled ? 'opacity-50' : ''
              }`}
            >
              <NodeTypeIcon type={archNode.type} className="h-5 w-5" />
            </span>
            <div
              data-testid={`arch-node-label-${archNode.id}`}
              title={archNode.label}
              className={`min-w-0 flex-1 truncate font-bold leading-none tracking-tight text-slate-50 ${
                zoomTier === 'compact-lg' ? 'text-[32px]' : 'text-[24px]'
              }`}
            >
              {archNode.label}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {compactStatus ? (
                <span
                  className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-extrabold leading-none ${
                    zoomTier === 'compact-lg' ? 'text-[18px]' : 'text-[14px]'
                  } ${compactStatus.cls}`}
                >
                  {compactStatus.label}
                </span>
              ) : (
                <span
                  className={`truncate font-semibold leading-none text-slate-300 ${
                    zoomTier === 'compact-lg' ? 'text-[17px]' : 'text-[14px]'
                  }`}
                >
                  {archNode.type === 'mq' ? MQ_ENGINE_LABELS[archNode.meta.engine] : NODE_TYPE_LABELS[archNode.type]}
                </span>
              )}
            </div>

            <span
              className={`shrink-0 font-bold leading-none tabular-nums ${
                zoomTier === 'compact-lg' ? 'text-[20px]' : 'text-[16px]'
              } ${
                isKilled
                  ? 'text-rose-300'
                  : isOverloaded
                    ? 'text-red-300'
                    : isWarn
                      ? 'text-amber-300'
                      : 'text-sky-200'
              }`}
            >
              {archNode.type === 'client' ? 'IN' : isKilled ? 'OFF' : formatPercent(metrics.utilization, 0)}
            </span>
          </div>

          <div
            className="h-2 w-full overflow-hidden rounded-full bg-slate-800/95"
            role="progressbar"
            aria-label={`${archNode.label} 포화도`}
            aria-valuenow={Math.round(metrics.utilization * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${utilPct}%` }} />
          </div>
        </>
      ) : (
        <>
          {/* Detailed High-Zoom Card (zoom >= 0.82 -> 14px label >= 11.48px screen) */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${visual.iconBgClass} ${
                  isKilled ? 'opacity-50' : ''
                }`}
              >
                <NodeTypeIcon type={archNode.type} className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div
                  data-testid={`arch-node-label-${archNode.id}`}
                  title={archNode.label}
                  className="truncate text-[14px] font-bold leading-tight text-slate-100"
                >
                  {archNode.label}
                </div>
                <div className="truncate text-[10px] leading-tight text-slate-400">
                  <span>{NODE_TYPE_LABELS[archNode.type]}</span>
                  <span className="mx-1 text-slate-600">·</span>
                  <span className="font-mono text-slate-300">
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
                className={`nodrag nopan inline-flex h-[32px] min-w-[50px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                  isKilled
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-slate-700 bg-slate-800/90 text-slate-200 hover:border-rose-500/60 hover:bg-rose-500/15 hover:text-rose-100'
                }`}
              >
                {isKilled ? (
                  <>
                    <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>복구</span>
                  </>
                ) : (
                  <>
                    <Power className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Kill</span>
                  </>
                )}
              </button>
            ) : (
              <span className="inline-flex h-[24px] shrink-0 items-center rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 text-[10px] font-medium text-sky-300">
                진입점
              </span>
            )}
          </div>

          {/* Compact Inline Status Row */}
          <div className="flex min-h-[18px] items-center gap-1 overflow-hidden">
            {isKilled && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-rose-500/40 bg-rose-500/20 px-1 py-0.5 text-[10px] font-semibold leading-none text-rose-200">
                <AlertOctagon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>중단됨 (Kill)</span>
              </span>
            )}
            {isCascadeDown && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-rose-500/30 bg-rose-500/15 px-1 py-0.5 text-[10px] font-semibold leading-none text-rose-300">
                <Unplug className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>연쇄 다운</span>
              </span>
            )}
            {isOverloaded && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-red-500/40 bg-red-500/20 px-1 py-0.5 text-[10px] font-semibold leading-none text-red-200">
                <Flame className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>과부하</span>
              </span>
            )}
            {metrics.spof && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/20 px-1 py-0.5 text-[10px] font-semibold leading-none text-amber-200">
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>SPOF</span>
              </span>
            )}
            {isCriticalPath && !isKilled && !isCascadeDown && (
              <span className="inline-flex shrink-0 items-center rounded border border-sky-500/30 bg-sky-500/15 px-1 py-0.5 text-[10px] font-medium leading-none text-sky-300">
                크리티컬
              </span>
            )}
            {archNode.type === 'mq' && (
              <span className="inline-flex shrink-0 items-center rounded border border-orange-500/30 bg-orange-500/15 px-1 py-0.5 text-[10px] font-medium leading-none text-orange-200">
                {MQ_ENGINE_LABELS[archNode.meta.engine]}
              </span>
            )}
          </div>

          {/* Saturation Bar & Metrics */}
          {archNode.type !== 'client' ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px] leading-none tabular-nums">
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
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${utilPct}%` }} />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-[10px] leading-none text-slate-300 tabular-nums">
              <span>유입 트래픽</span>
              <span className="truncate font-semibold text-sky-300">{formatTps(metrics.inflowTps)} req/s</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const ArchNodeCard = memo(ArchNodeCardInner);
