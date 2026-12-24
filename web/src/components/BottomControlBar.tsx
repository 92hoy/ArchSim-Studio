import type { Diagnosis } from '@shared/api/contracts';
import type { ArchSpec, Workload } from '@shared/dsl';
import { saturationDau, type SimResult } from '@shared/simulator';
import { Sparkles } from 'lucide-react';
import { DAU_LOG_MAX, DAU_LOG_MIN, dauToSlider, formatDauKorean, formatTps, sliderToDau } from '../lib/format';
import type { ViewportMode } from '../lib/useViewport';
import { KpiHud } from './KpiHud';
import type { MetricId } from './MetricSheet';
import { Tip } from './ui';

interface BottomControlBarProps {
  viewportMode: ViewportMode;
  spec: ArchSpec;
  workload: Workload;
  simResult: SimResult;
  diagnoses: Diagnosis[];
  harnessBusy: boolean;
  onChangeWorkload: (next: Workload) => void;
  onSelectNode: (nodeId: string) => void;
  onOpenMetric: (id: MetricId) => void;
  onStartAiImprove: () => void;
}

export function BottomControlBar({ viewportMode, spec, workload, simResult, diagnoses, harnessBusy, onChangeWorkload, onSelectNode, onOpenMetric, onStartAiImprove }: BottomControlBarProps) {
  const issueCount = diagnoses.filter((d) => d.code !== 'HEALTHY').length;
  const hasUrgentIssue = issueCount > 0 || simResult.spofIds.length > 0 || simResult.maxUtilization >= 0.85 || !simResult.syncAlive;
  const isDesktop = viewportMode === 'desktop';

  const limit = saturationDau(workload, simResult);
  const limitInRange = limit !== null && Math.log10(limit) > DAU_LOG_MIN && Math.log10(limit) < DAU_LOG_MAX;
  const limitPct = limitInRange ? ((Math.log10(limit) - DAU_LOG_MIN) / (DAU_LOG_MAX - DAU_LOG_MIN)) * 100 : 0;
  const limitNode = spec.nodes.find((n) => n.id === simResult.bottleneckId)?.label;
  const over = simResult.maxUtilization >= 1;

  const slider = (
    <div className={`min-w-0 ${isDesktop ? 'w-[300px] shrink-0 xl:w-[360px]' : 'flex-1'}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor="slider-dau" className="truncate text-xs text-slate-300">
          하루 사용자 <strong className="text-base font-bold tabular-nums text-slate-50">{formatDauKorean(workload.dau)}명</strong>
        </label>
        <Tip text="가장 붐비는 순간 1초에 들어오는 요청 수입니다." side="top" align="end">
          <span data-testid="control-peak-tps" className="whitespace-nowrap text-xs tabular-nums text-slate-300">
            피크 {formatTps(simResult.peakTps)} TPS
          </span>
        </Tip>
      </div>
      <div className="relative mt-1 h-6">
        {limitInRange && <span aria-hidden="true" className="absolute top-0 h-6 w-0.5 rounded bg-pencil" style={{ left: `calc(${limitPct}% + ${10 - limitPct * 0.2}px)` }} />}
        <input
          id="slider-dau"
          data-testid="slider-dau"
          type="range"
          min={DAU_LOG_MIN}
          max={DAU_LOG_MAX}
          step={0.02}
          value={dauToSlider(workload.dau)}
          aria-valuetext={`${formatDauKorean(workload.dau)}명`}
          onChange={(e) => onChangeWorkload({ ...workload, dau: sliderToDau(Number(e.target.value)) })}
          className="studio-slider absolute inset-x-0 top-[9px] w-full"
        />
      </div>
      {limitInRange && (
        <p data-testid="dau-limit" className={`truncate text-2xs ${over ? 'text-pencil' : 'text-slate-300'}`}>
          {over ? '한계를 넘었습니다. ' : ''}
          {formatDauKorean(Math.floor(limit))}명부터 {limitNode} 포화
        </p>
      )}
    </div>
  );

  const cta = (
    <button
      type="button"
      data-testid="ai-improve-cta"
      data-emphasized={hasUrgentIssue ? 'true' : 'false'}
      onClick={onStartAiImprove}
      disabled={harnessBusy}
      className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold disabled:opacity-60 ${
        hasUrgentIssue ? 'bg-chalk text-ink hover:bg-chalk-soft' : 'border border-slate-600 text-slate-100 hover:bg-raised'
      }`}
    >
      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">AI 자동 개선{hasUrgentIssue && issueCount > 0 ? ` (${issueCount})` : ''}</span>
    </button>
  );
  const kpis = <KpiHud spec={spec} simResult={simResult} viewportMode={viewportMode} onSelectNode={onSelectNode} onOpenMetric={onOpenMetric} />;

  return (
    <footer aria-label="트래픽과 지표" data-testid="bottom-control-bar" className="z-20 shrink-0 border-t border-slate-800 bg-chrome safe-pb">
      {isDesktop ? (
        <div className="flex items-center gap-4 px-4 py-2">
          {slider}
          <div className="min-w-0 flex-1">{kpis}</div>
          {cta}
        </div>
      ) : (
        <div className="flex flex-col gap-2 px-3 py-2">
          {kpis}
          <div className="flex items-center gap-3">
            {slider}
            {cta}
          </div>
        </div>
      )}
    </footer>
  );
}
