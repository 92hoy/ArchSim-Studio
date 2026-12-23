import type { ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import {
  Activity,
  AlertTriangle,
  Clock,
  DollarSign,
  Gauge,
  Layers,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { formatAvailability, formatMs, formatPercent, formatTps, formatUsd } from '../lib/format';

interface KpiHudProps {
  spec: ArchSpec;
  simResult: SimResult;
  onSelectNode: (nodeId: string) => void;
}

export function KpiHud({ spec, simResult, onSelectNode }: KpiHudProps) {
  const bottleneckNode = simResult.bottleneckId
    ? spec.nodes.find((n) => n.id === simResult.bottleneckId)
    : null;
  const spofCount = simResult.spofIds.length;
  const availCritical = !simResult.syncAlive || simResult.availability < 0.99;
  const p95Critical = simResult.p95Ms >= 500;
  const utilCritical = simResult.maxUtilization >= 1;
  const utilWarn = simResult.maxUtilization >= 0.7 && simResult.maxUtilization < 1;
  const hasBacklog = simResult.backlogTps > 0;

  return (
    <section
      aria-label="실시간 시뮬레이션 KPI"
      data-testid="kpi-hud"
      className="shrink-0 border-b border-slate-800/90 bg-[#0d131c] px-3 py-2"
    >
      <div className="flex gap-2 overflow-x-auto pb-0.5 sm:grid sm:grid-cols-4 sm:overflow-visible sm:pb-0 xl:grid-cols-7">
        {/* 1. Availability */}
        <div
          data-testid="kpi-availability"
          className={`min-w-[132px] shrink-0 rounded-lg border px-2.5 py-2 sm:min-w-0 ${
            availCritical
              ? 'border-rose-500/50 bg-rose-950/30'
              : 'border-slate-800 bg-[#111822]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>가용성</span>
            <Activity className={`h-3.5 w-3.5 ${availCritical ? 'text-rose-400' : 'text-emerald-400'}`} aria-hidden="true" />
          </div>
          <div className={`mt-1 text-sm font-bold tabular-nums ${availCritical ? 'text-rose-200' : 'text-emerald-300'}`}>
            {formatAvailability(simResult.availability)}
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-400">
            {simResult.syncAlive ? '동기 경로 정상' : '동기 경로 단절'}
          </div>
        </div>

        {/* 2. p95 Latency */}
        <div
          data-testid="kpi-p95"
          className={`min-w-[132px] shrink-0 rounded-lg border px-2.5 py-2 sm:min-w-0 ${
            p95Critical
              ? 'border-amber-500/50 bg-amber-950/25'
              : 'border-slate-800 bg-[#111822]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>p95 지연</span>
            <Clock className={`h-3.5 w-3.5 ${p95Critical ? 'text-amber-400' : 'text-sky-400'}`} aria-hidden="true" />
          </div>
          <div className={`mt-1 text-sm font-bold tabular-nums ${p95Critical ? 'text-amber-200' : 'text-slate-100'}`}>
            {formatMs(simResult.p95Ms)}
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-400">
            경로 {simResult.criticalPath.length}홉
          </div>
        </div>

        {/* 3. Peak TPS */}
        <div data-testid="kpi-peak-tps" className="min-w-[132px] shrink-0 rounded-lg border border-slate-800 bg-[#111822] px-2.5 py-2 sm:min-w-0">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Peak TPS</span>
            <TrendingUp className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-1 text-sm font-bold tabular-nums text-sky-200">
            {formatTps(simResult.peakTps)} req/s
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-400">시뮬레이터 계산값</div>
        </div>

        {/* 4. Max Utilization / Bottleneck */}
        <button
          type="button"
          data-testid="kpi-max-util"
          disabled={!bottleneckNode}
          onClick={() => bottleneckNode && onSelectNode(bottleneckNode.id)}
          className={`min-w-[136px] shrink-0 rounded-lg border px-2.5 py-2 text-left transition-colors sm:min-w-0 ${
            utilCritical
              ? 'border-red-500/60 bg-red-950/30 hover:bg-red-950/45'
              : utilWarn
                ? 'border-amber-500/40 bg-amber-950/20 hover:bg-amber-950/35'
                : 'border-slate-800 bg-[#111822] hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>최대 포화도</span>
            <Gauge
              className={`h-3.5 w-3.5 ${utilCritical ? 'text-red-400' : utilWarn ? 'text-amber-400' : 'text-emerald-400'}`}
              aria-hidden="true"
            />
          </div>
          <div
            className={`mt-1 text-sm font-bold tabular-nums ${
              utilCritical ? 'text-red-200' : utilWarn ? 'text-amber-200' : 'text-slate-100'
            }`}
          >
            {formatPercent(simResult.maxUtilization, 1)}
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-400">
            병목: {bottleneckNode ? bottleneckNode.label : '없음'}
          </div>
        </button>

        {/* 5. SPOF Count */}
        <button
          type="button"
          data-testid="kpi-spof"
          disabled={spofCount === 0}
          onClick={() => {
            const firstSpof = simResult.spofIds[0];
            if (firstSpof) onSelectNode(firstSpof);
          }}
          className={`min-w-[126px] shrink-0 rounded-lg border px-2.5 py-2 text-left transition-colors sm:min-w-0 ${
            spofCount > 0
              ? 'border-amber-500/50 bg-amber-950/25 hover:bg-amber-950/40'
              : 'border-slate-800 bg-[#111822]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>SPOF 수</span>
            {spofCount > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            )}
          </div>
          <div className={`mt-1 text-sm font-bold tabular-nums ${spofCount > 0 ? 'text-amber-200' : 'text-emerald-300'}`}>
            {spofCount}개
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-400">
            {spofCount > 0 ? simResult.spofIds.join(', ') : '단일 장애점 없음'}
          </div>
        </button>

        {/* 6. Monthly Cost */}
        <div
          data-testid="kpi-cost"
          className="min-w-[138px] shrink-0 rounded-lg border border-slate-800 bg-[#111822] px-2.5 py-2 sm:min-w-0"
          title={`컴퓨팅 ${formatUsd(simResult.cost.compute)} · 스토리지 ${formatUsd(simResult.cost.storage)} · 이그레스 ${formatUsd(simResult.cost.egress)}`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>예상 월 비용</span>
            <DollarSign className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-1 text-sm font-bold tabular-nums text-slate-100">
            {formatUsd(simResult.cost.total)}/월
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-400 tabular-nums">
            컴퓨팅 {formatUsd(simResult.cost.compute)} · 전송 {formatUsd(simResult.cost.egress)}
          </div>
        </div>

        {/* 7. Async Latency & Backlog */}
        <div
          data-testid="kpi-async"
          className={`min-w-[138px] shrink-0 rounded-lg border px-2.5 py-2 sm:min-w-0 ${
            hasBacklog
              ? 'border-orange-500/50 bg-orange-950/25'
              : 'border-slate-800 bg-[#111822]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>비동기 지연·적체</span>
            <Layers className={`h-3.5 w-3.5 ${hasBacklog ? 'text-orange-400' : 'text-slate-400'}`} aria-hidden="true" />
          </div>
          <div className={`mt-1 text-sm font-bold tabular-nums ${hasBacklog ? 'text-orange-200' : 'text-slate-100'}`}>
            {simResult.asyncLatencyMs === null ? '큐 없음' : formatMs(simResult.asyncLatencyMs)}
          </div>
          <div className={`mt-0.5 truncate text-[10px] tabular-nums ${hasBacklog ? 'text-orange-300 font-medium' : 'text-slate-400'}`}>
            {simResult.asyncLatencyMs === null
              ? '동기 전용 구조'
              : hasBacklog
                ? `적체 +${formatTps(simResult.backlogTps)} msg/s`
                : '적체 없음 (0 msg/s)'}
          </div>
        </div>
      </div>
    </section>
  );
}
