import type { Diagnosis } from '@shared/api/contracts';
import type { ArchSpec, Workload } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { Sparkles, TrendingUp } from 'lucide-react';
import {
  DAU_LOG_MAX,
  DAU_LOG_MIN,
  dauToSlider,
  formatDauKorean,
  formatTps,
  sliderToDau,
} from '../lib/format';
import type { ViewportMode } from '../lib/useViewport';
import { KpiHud } from './KpiHud';

interface BottomControlBarProps {
  viewportMode: ViewportMode;
  spec: ArchSpec;
  workload: Workload;
  simResult: SimResult;
  diagnoses: Diagnosis[];
  harnessBusy: boolean;
  onChangeWorkload: (next: Workload) => void;
  onSelectNode: (nodeId: string) => void;
  onStartAiImprove: () => void;
}

export function BottomControlBar({
  viewportMode,
  spec,
  workload,
  simResult,
  diagnoses,
  harnessBusy,
  onChangeWorkload,
  onSelectNode,
  onStartAiImprove,
}: BottomControlBarProps) {
  const issueCount = diagnoses.filter((d) => d.code !== 'HEALTHY').length;
  const hasUrgentIssue =
    issueCount > 0 ||
    simResult.spofIds.length > 0 ||
    simResult.maxUtilization >= 0.85 ||
    !simResult.syncAlive;

  const isDesktop = viewportMode === 'desktop';
  const isTablet = viewportMode === 'tablet';
  const isMobile = viewportMode === 'mobile';

  const sliderBlock = (
    <div className={`flex min-w-0 flex-col justify-center ${isMobile ? 'gap-0.5' : 'gap-1'} ${isDesktop ? 'w-[260px] xl:w-[310px] shrink-0' : 'flex-1'}`}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <label htmlFor="slider-dau" className="flex items-center gap-1 font-medium text-slate-300">
          <TrendingUp className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
          <span>트래픽</span>
        </label>
        <div className="flex items-center gap-1.5 tabular-nums">
          <span className="font-bold text-sky-300">{formatDauKorean(workload.dau)} DAU</span>
          <span className="text-slate-600">·</span>
          <span data-testid="control-peak-tps" className="font-semibold text-slate-100">
            {formatTps(simResult.peakTps)} TPS
          </span>
        </div>
      </div>
      <input
        id="slider-dau"
        data-testid="slider-dau"
        type="range"
        min={DAU_LOG_MIN}
        max={DAU_LOG_MAX}
        step={0.02}
        value={dauToSlider(workload.dau)}
        onChange={(e) => onChangeWorkload({ ...workload, dau: sliderToDau(Number(e.target.value)) })}
        className="studio-slider w-full"
      />
    </div>
  );

  const ctaButton = (
    <button
      type="button"
      data-testid="ai-improve-cta"
      data-emphasized={hasUrgentIssue ? 'true' : 'false'}
      onClick={onStartAiImprove}
      disabled={harnessBusy}
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${
        isMobile ? 'min-h-[42px] w-full' : 'min-h-[44px]'
      } ${
        hasUrgentIssue
          ? 'border border-emerald-300/60 bg-emerald-400 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.28)] hover:bg-emerald-300'
          : 'border border-emerald-500/45 bg-emerald-500/18 text-emerald-100 hover:bg-emerald-500/28'
      }`}
    >
      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">AI 자동 개선</span>
      {hasUrgentIssue && (
        <span className="rounded-md bg-slate-950/20 px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums">
          {issueCount > 0 ? `${issueCount}건 감지` : '개선 권장'}
        </span>
      )}
    </button>
  );

  return (
    <footer
      aria-label="시뮬레이션 컨트롤 바"
      data-testid="bottom-control-bar"
      className="z-20 shrink-0 border-t border-slate-800/90 bg-[#0c121b] safe-pb"
    >
      {/* Desktop (>= 1024px): Single crisp row */}
      {isDesktop && (
        <div className="flex items-center gap-3 px-3.5 py-2">
          {sliderBlock}
          <div className="min-w-0 flex-1">
            <KpiHud
              spec={spec}
              simResult={simResult}
              viewportMode="desktop"
              onSelectNode={onSelectNode}
            />
          </div>
          {ctaButton}
        </div>
      )}

      {/* Tablet (768~1023px): Single-row compact KPI chips + Slider & 44px CTA */}
      {isTablet && (
        <div className="flex flex-col gap-2 px-3 py-2">
          <KpiHud
            spec={spec}
            simResult={simResult}
            viewportMode="tablet"
            onSelectNode={onSelectNode}
          />
          <div className="flex items-center gap-3">
            {sliderBlock}
            {ctaButton}
          </div>
        </div>
      )}

      {/* Mobile (< 768px): Compact Slider + 2x2 KPI grid + Full-width CTA */}
      {isMobile && (
        <div className="flex flex-col gap-1.5 px-2.5 py-1.5">
          {sliderBlock}
          <KpiHud
            spec={spec}
            simResult={simResult}
            viewportMode="mobile"
            onSelectNode={onSelectNode}
          />
          {ctaButton}
        </div>
      )}
    </footer>
  );
}
