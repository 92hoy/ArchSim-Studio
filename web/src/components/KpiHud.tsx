import type { ArchSpec } from '@shared/dsl';
import { HIGH_LATENCY_P95_MS, type SimResult } from '@shared/simulator';
import { Activity, AlertTriangle, Clock, DollarSign, ShieldCheck } from 'lucide-react';
import { formatAvailability, formatMs, formatUsd } from '../lib/format';
import type { ViewportMode } from '../lib/useViewport';

interface KpiHudProps {
  spec: ArchSpec;
  simResult: SimResult;
  viewportMode?: ViewportMode;
  onSelectNode: (nodeId: string) => void;
}

export function KpiHud({ spec: _spec, simResult, viewportMode = 'desktop', onSelectNode }: KpiHudProps) {
  const spofCount = simResult.spofIds.length;
  const availCritical = !simResult.syncAlive || simResult.availability < 0.99;
  const p95Critical = simResult.p95Ms >= HIGH_LATENCY_P95_MS;
  const isMobile = viewportMode === 'mobile';
  const isTablet = viewportMode === 'tablet';

  const containerClass = isMobile
    ? 'grid grid-cols-2 gap-1 w-full min-w-0'
    : 'grid grid-cols-4 gap-1.5 min-w-0';

  const cardBase = isMobile
    ? 'flex min-w-0 items-center justify-between gap-1 rounded-lg border px-2 py-1'
    : isTablet
      ? 'flex min-w-0 items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5'
      : 'flex min-w-0 flex-col justify-center rounded-lg border px-2.5 py-1.5';

  return (
    <section
      aria-label="핵심 시뮬레이션 KPI"
      data-testid="kpi-hud"
      className={containerClass}
    >
      {/* 1. p95 Latency */}
      <div
        data-testid="kpi-p95"
        className={`${cardBase} ${
          p95Critical
            ? 'border-amber-500/55 bg-amber-950/30'
            : 'border-slate-800 bg-[#111824]'
        }`}
      >
        <div className="flex items-center gap-1 text-[10px] text-slate-400">
          <Clock className={`h-3 w-3 shrink-0 ${p95Critical ? 'text-amber-400' : 'text-sky-400'}`} aria-hidden="true" />
          <span className="truncate">p95</span>
        </div>
        <div className={`truncate text-xs font-bold tabular-nums ${p95Critical ? 'text-amber-200' : 'text-slate-100'}`}>
          {formatMs(simResult.p95Ms)}
        </div>
      </div>

      {/* 2. Availability */}
      <div
        data-testid="kpi-availability"
        className={`${cardBase} ${
          availCritical
            ? 'border-rose-500/55 bg-rose-950/35'
            : 'border-slate-800 bg-[#111824]'
        }`}
      >
        <div className="flex items-center gap-1 text-[10px] text-slate-400">
          <Activity className={`h-3 w-3 shrink-0 ${availCritical ? 'text-rose-400' : 'text-emerald-400'}`} aria-hidden="true" />
          <span className="truncate">가용성</span>
          {!isTablet && !isMobile && (
            <span className={`ml-auto truncate text-[9px] ${availCritical ? 'text-rose-300' : 'text-slate-500'}`}>
              {simResult.syncAlive ? '정상' : '단절'}
            </span>
          )}
        </div>
        <div className={`truncate text-xs font-bold tabular-nums ${availCritical ? 'text-rose-200' : 'text-emerald-300'}`}>
          {formatAvailability(simResult.availability)}
          {(isMobile || isTablet) && !simResult.syncAlive ? ' (단절)' : ''}
        </div>
      </div>

      {/* 3. SPOF */}
      <button
        type="button"
        data-testid="kpi-spof"
        disabled={spofCount === 0}
        onClick={() => {
          const firstSpof = simResult.spofIds[0];
          if (firstSpof) onSelectNode(firstSpof);
        }}
        className={`${cardBase} text-left transition-colors ${
          spofCount > 0
            ? 'border-amber-500/55 bg-amber-950/30 hover:bg-amber-950/45'
            : 'border-slate-800 bg-[#111824] disabled:cursor-default'
        }`}
      >
        <div className="flex items-center gap-1 text-[10px] text-slate-400">
          {spofCount > 0 ? (
            <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <span className="truncate">SPOF</span>
        </div>
        <div className={`truncate text-xs font-bold tabular-nums ${spofCount > 0 ? 'text-amber-200' : 'text-emerald-300'}`}>
          {spofCount}개
        </div>
      </button>

      {/* 4. Monthly Cost */}
      <div
        data-testid="kpi-cost"
        className={`${cardBase} border-slate-800 bg-[#111824]`}
        title={`컴퓨팅 ${formatUsd(simResult.cost.compute)} · 스토리지 ${formatUsd(simResult.cost.storage)} · 전송 ${formatUsd(simResult.cost.egress)}`}
      >
        <div className="flex items-center gap-1 text-[10px] text-slate-400">
          <DollarSign className="h-3 w-3 shrink-0 text-teal-400" aria-hidden="true" />
          <span className="truncate">월 비용</span>
        </div>
        <div className="truncate text-xs font-bold tabular-nums text-slate-100">
          {formatUsd(simResult.cost.total)}/월
        </div>
      </div>
    </section>
  );
}
