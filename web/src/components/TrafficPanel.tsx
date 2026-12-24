import { type CSSProperties, useState } from 'react';
import type { ArchSpec, Workload } from '@shared/dsl';
import { saturationDau, type SimResult } from '@shared/simulator';
import { ChevronDown } from 'lucide-react';
import { DAU_LOG_MAX, DAU_LOG_MIN, dauToSlider, sliderToDau } from '../lib/format';
import { formatPeople } from '../lib/preview';
import { Tip } from './ui';

interface TrafficPanelProps {
  spec: ArchSpec;
  workload: Workload;
  simResult: SimResult;
  onChangeWorkload: (next: Workload) => void;
}

const THUMB_PX = 18;
const fill = (pct: number) => ({ '--p': `calc(${pct}% + ${THUMB_PX / 2 - (pct * THUMB_PX) / 100}px)` }) as CSSProperties;

/** 하루 사용자, 포화 지점, 트래픽 성격 */
export function TrafficPanel({ spec, workload, simResult, onChangeWorkload }: TrafficPanelProps) {
  const [advanced, setAdvanced] = useState(false);
  const toPct = (dau: number) => ((dauToSlider(dau) - DAU_LOG_MIN) / (DAU_LOG_MAX - DAU_LOG_MIN)) * 100;
  const limit = saturationDau(workload, simResult);
  const inRange = limit !== null && Math.log10(limit) > DAU_LOG_MIN && Math.log10(limit) < DAU_LOG_MAX;
  const over = simResult.maxUtilization >= 1;
  const limitNode = spec.nodes.find((n) => n.id === simResult.bottleneckId)?.label;
  const people = formatPeople(workload.dau);

  return (
    <section aria-label="트래픽" data-testid="bottom-control-bar" className="border-b border-line bg-panel px-4 pb-1.5 pt-3.5">
      <div className="flex items-baseline justify-between gap-3 whitespace-nowrap text-sm text-mute">
        <label htmlFor="slider-dau">
          하루 사용자 <strong className="font-semibold text-fg">{people}</strong>
        </label>
        <Tip text="가장 붐비는 순간 1초에 들어오는 요청 수입니다." align="end">
          <span data-testid="control-peak-tps">초당 {Math.round(simResult.peakTps).toLocaleString('ko-KR')}건</span>
        </Tip>
      </div>
      <div className="relative mt-1.5 h-10">
        <input
          id="slider-dau"
          data-testid="slider-dau"
          type="range"
          min={DAU_LOG_MIN}
          max={DAU_LOG_MAX}
          step={0.02}
          value={dauToSlider(workload.dau)}
          aria-valuetext={people}
          data-over={over}
          style={fill(toPct(workload.dau))}
          onChange={(e) => onChangeWorkload({ ...workload, dau: sliderToDau(Number(e.target.value)) })}
          className="studio-slider touch-slider absolute inset-0 w-full"
        />
        {inRange && <span aria-hidden="true" data-testid="dau-limit-mark" className="limit-mark" style={fill(toPct(limit))} />}
      </div>
      {limit === null ? (
        <p className="text-2xs text-bad-fg">요청을 처리할 수 없음</p>
      ) : (
        inRange && (
          <p data-testid="dau-limit" className={`text-2xs ${over ? 'text-bad-fg' : 'text-mute'}`}>
            {formatPeople(limit)}부터 {limitNode} 포화
          </p>
        )
      )}

      <button
        type="button"
        data-testid="inspector-advanced-toggle"
        aria-expanded={advanced}
        aria-controls="inspector-advanced-content"
        onClick={() => setAdvanced((v) => !v)}
        className="-mx-2 mt-1 flex min-h-10 w-[calc(100%+16px)] items-center gap-2 rounded-btn px-2 text-left text-xs text-mute hover:bg-btn-hover hover:text-fg"
      >
        <span className="min-w-0 flex-1">
          피크 배수 <strong className="font-semibold text-fg">{workload.peakFactor.toFixed(1)}배</strong>, 캐시 히트율 <strong className="font-semibold text-fg">{Math.round(workload.cacheHitRate * 100)}%</strong>
        </span>
        <span className="shrink-0">{advanced ? '접기' : '바꾸기'}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 ${advanced ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {advanced && (
        <div id="inspector-advanced-content" data-testid="inspector-advanced-content" className="grid gap-1 pb-2 pt-1">
          <label htmlFor="slider-peak" className="text-xs text-mute">
            피크 배수: 평소보다 가장 붐빌 때 몇 배가 몰리는지
          </label>
          <input id="slider-peak" data-testid="slider-peak" type="range" min={1} max={20} step={0.5} value={workload.peakFactor} aria-valuetext={`${workload.peakFactor.toFixed(1)}배`} style={fill(((workload.peakFactor - 1) / 19) * 100)} onChange={(e) => onChangeWorkload({ ...workload, peakFactor: Number(e.target.value) })} className="studio-slider touch-slider w-full" />
          <label htmlFor="slider-cache-hit" className="text-xs text-mute">
            캐시 히트율: DB까지 가지 않고 캐시가 답하는 비율
          </label>
          <input id="slider-cache-hit" data-testid="slider-cache-hit" type="range" min={0} max={0.99} step={0.01} value={workload.cacheHitRate} aria-valuetext={`${Math.round(workload.cacheHitRate * 100)}%`} style={fill((workload.cacheHitRate / 0.99) * 100)} onChange={(e) => onChangeWorkload({ ...workload, cacheHitRate: Number(e.target.value) })} className="studio-slider touch-slider w-full" />
        </div>
      )}
    </section>
  );
}
