import { memo } from 'react';
import { Handle, type NodeProps, NodeToolbar, Position, useViewportStore } from '@xyflow/react';
import { ExternalLink, Power, RotateCcw } from 'lucide-react';
import { formatMs, formatPercent, formatTps, MQ_ENGINE_LABELS, NODE_TYPE_LABELS, TIER_LABELS } from '../lib/format';
import { type ArchFlowNode, getZoomTier, NODE_STYLES, type ZoomTier } from '../lib/layout';
import { KRR_PULSE_URL } from '../lib/links';
import { NodeTypeIcon } from './NodeTypeIcon';

const zoomTierSelector = (state: { transform: [number, number, number] }): ZoomTier => getZoomTier(state.transform[2]);

function ArchNodeCardInner({ data, selected }: NodeProps<ArchFlowNode>) {
  const zoomTier = useViewportStore(zoomTierSelector);
  const { archNode, metrics, direction, isCriticalPath, onToggleKill, onSelect } = data;
  const visual = NODE_STYLES[archNode.type];
  const isTB = direction === 'TB';
  const isKilled = metrics.killed;
  const isCascadeDown = !isKilled && metrics.down;
  const isOverloaded = !isKilled && !isCascadeDown && metrics.utilization >= 1;
  const isWarn = !isKilled && !isCascadeDown && metrics.utilization >= 0.7 && metrics.utilization < 1;
  const isClient = archNode.type === 'client';
  const isCompact = zoomTier !== 'detailed';
  const isFar = zoomTier === 'compact-lg';
  const utilPct = Math.min(100, Math.max(0, metrics.utilization * 100));

  const surface = isKilled
    ? 'border-dashed border-pencil bg-[#dfe6f0] text-ink/65'
    : isCascadeDown || isOverloaded
      ? 'border-red-600 bg-[#ffe9e5] text-ink'
      : isCriticalPath
        ? 'border-chalk bg-paper text-ink'
        : 'border-paper bg-paper text-ink';
  const ring = selected ? 'outline-[3px] outline-offset-[3px] outline-chalk' : 'outline-none';
  const barColor = isKilled ? 'bg-ink/30' : isOverloaded ? 'bg-red-600' : isWarn ? 'bg-amber-600' : 'bg-emerald-700';
  const valueTone = isKilled || isOverloaded ? 'text-red-700' : isWarn ? 'text-amber-800' : 'text-ink';

  const status = isKilled
    ? { label: '꺼짐', cls: 'bg-ink/80 text-paper' }
    : isCascadeDown
      ? { label: '함께 멈춤', cls: 'bg-red-700 text-white' }
      : isOverloaded
        ? { label: '과부하', cls: 'bg-red-700 text-white' }
        : metrics.spof
          ? { label: '단일 장애점', cls: 'bg-amber-200 text-amber-950' }
          : null;
  const kindLabel = archNode.type === 'mq' ? MQ_ENGINE_LABELS[archNode.meta.engine] : NODE_TYPE_LABELS[archNode.type];

  const bar = (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-ink/15"
      role="progressbar"
      aria-label={`${archNode.label} 포화도`}
      aria-valuenow={Math.round(metrics.utilization * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${utilPct}%` }} />
    </div>
  );

  return (
    <>
      {archNode.type === 'mq' && (
        <NodeToolbar isVisible position={isTB ? Position.Bottom : Position.Top} offset={isFar ? 1 : 5}>
          <a
            href={KRR_PULSE_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`krr-pulse-node-${archNode.id}`}
            aria-label={`${archNode.label}의 브로커를 KRR Pulse에서 실험하기, 새 탭`}
            className={`${isFar ? 'h-6 px-2.5' : 'h-7 px-3'} inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-orange-200 text-2xs font-bold text-ink hover:bg-orange-100`}
          >
            KRR Pulse
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </NodeToolbar>
      )}
      <div
        data-testid={`arch-node-${archNode.id}`}
        data-node-type={archNode.type}
        data-zoom-tier={zoomTier}
        data-killed={isKilled ? 'true' : 'false'}
        data-down={metrics.down ? 'true' : 'false'}
        data-overloaded={isOverloaded ? 'true' : 'false'}
        onClick={() => onSelect(archNode.id)}
        className={`relative flex h-[96px] w-[248px] flex-col justify-between rounded-lg border-2 px-2.5 py-2 text-left ${surface} ${ring}`}
      >
        <Handle type="target" position={isTB ? Position.Top : Position.Left} />
        <Handle type="source" position={isTB ? Position.Bottom : Position.Right} />

        {isCompact ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${visual.iconBgClass} ${isKilled ? 'opacity-50' : ''}`}>
                <NodeTypeIcon type={archNode.type} className="h-5 w-5" />
              </span>
              <div data-testid={`arch-node-label-${archNode.id}`} title={archNode.label} className={`min-w-0 flex-1 truncate font-bold leading-tight tracking-tight ${isFar ? 'text-[30px]' : 'text-[23px]'}`}>
                {archNode.label}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              {status ? (
                <span className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-bold leading-none ${isFar ? 'text-[25px]' : 'text-[19px]'} ${status.cls}`}>{status.label}</span>
              ) : (
                <span className={`truncate leading-tight ${isFar ? 'text-[25px]' : 'text-[19px]'}`}>{kindLabel}</span>
              )}
              <span className={`shrink-0 font-bold leading-none tabular-nums ${isFar ? 'text-[27px]' : 'text-[21px]'} ${valueTone}`}>
                {isClient ? '' : isKilled ? 'OFF' : formatPercent(metrics.utilization, 0)}
              </span>
            </div>
            {!isClient && bar}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-1.5">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${visual.iconBgClass} ${isKilled ? 'opacity-50' : ''}`}>
                <NodeTypeIcon type={archNode.type} className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div data-testid={`arch-node-label-${archNode.id}`} title={archNode.label} className="truncate text-[15px] font-bold leading-tight">
                  {archNode.label}
                </div>
                <div className="truncate text-[12px] leading-tight">{isClient ? '트래픽이 시작되는 곳' : `${kindLabel} ${TIER_LABELS[archNode.tier]} ${archNode.replicas}대`}</div>
              </div>
              {!isClient && (
                <button
                  type="button"
                  data-testid={`node-kill-btn-${archNode.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleKill(archNode.id);
                  }}
                  aria-label={isKilled ? `${archNode.label} 복구` : `${archNode.label} Kill`}
                  aria-pressed={isKilled}
                  className={`nodrag nopan inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-[12px] font-bold ${
                    isKilled ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'bg-ink/8 text-red-700 hover:bg-red-700 hover:text-white'
                  }`}
                >
                  {isKilled ? <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> : <Power className="h-3.5 w-3.5" aria-hidden="true" />}
                  {isKilled ? '켜기' : 'Kill'}
                </button>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-[12px] leading-none tabular-nums">
              {status ? <span className={`shrink-0 rounded px-1.5 py-1 font-bold leading-none ${status.cls}`}>{status.label}</span> : <span>{formatTps(metrics.inflowTps)} TPS</span>}
              <span className="truncate">
                {isClient ? '' : <>{formatMs(metrics.latencyMs)} <strong className={`ml-1 text-[14px] ${valueTone}`}>{isKilled ? '0%' : formatPercent(metrics.utilization, 0)}</strong></>}
              </span>
            </div>
            {!isClient && bar}
          </>
        )}
      </div>
    </>
  );
}

export const ArchNodeCard = memo(ArchNodeCardInner);
