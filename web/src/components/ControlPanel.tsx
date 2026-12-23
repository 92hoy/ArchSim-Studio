import { useState } from 'react';
import type { Diagnosis, GenerateResponse } from '@shared/api/contracts';
import { type ArchSpec, PRESET_IDS, type PresetId, PRESETS, type Workload } from '@shared/dsl';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Sliders,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiGenerateArchitecture, describeApiError } from '../lib/api';
import {
  DAU_LOG_MAX,
  DAU_LOG_MIN,
  dauToSlider,
  DIAGNOSIS_LABELS,
  formatDauKorean,
  formatTps,
  sliderToDau,
} from '../lib/format';

interface ControlPanelProps {
  spec: ArchSpec;
  activePresetId: PresetId | null;
  workload: Workload;
  peakTps: number;
  diagnoses: Diagnosis[];
  onSelectPreset: (id: PresetId) => void;
  onGeneratedSpec: (res: GenerateResponse) => void;
  onChangeWorkload: (next: Workload) => void;
  onSelectNode: (nodeId: string) => void;
}

const PRESET_DESCRIPTIONS: Record<PresetId, { title: string; subtitle: string }> = {
  'commerce-500k': {
    title: '커머스 50만 DAU',
    subtitle: 'CDN · 캐시 · Kafka 비동기 주문',
  },
  'realtime-chat': {
    title: '실시간 채팅',
    subtitle: 'Redis Streams 팬아웃 · 미디어',
  },
  'url-shortener': {
    title: '단축 URL',
    subtitle: '초고속 읽기 · 캐시 중심 구조',
  },
};

export function ControlPanel({
  spec,
  activePresetId,
  workload,
  peakTps,
  diagnoses,
  onSelectPreset,
  onGeneratedSpec,
  onChangeWorkload,
  onSelectNode,
}: ControlPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genMeta, setGenMeta] = useState<Pick<GenerateResponse, 'cache' | 'corrections' | 'sources'> | null>(null);
  const [genError, setGenError] = useState<ReturnType<typeof describeApiError> | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 5) {
      setGenError({
        title: '프롬프트가 너무 짧습니다',
        detail: '원하는 아키텍처 요구사항을 5자 이상 입력해 주세요.',
        issues: [],
      });
      return;
    }
    setGenerating(true);
    setGenError(null);
    try {
      const res = await apiGenerateArchitecture(trimmed);
      setGenMeta({ cache: res.cache, corrections: res.corrections, sources: res.sources });
      onGeneratedSpec(res);
    } catch (err) {
      setGenError(describeApiError(err));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3.5 text-sm">
      {/* Presets */}
      <section aria-labelledby="presets-heading" className="space-y-2">
        <h2 id="presets-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          아키텍처 프리셋 (3종)
        </h2>
        <div className="grid grid-cols-1 gap-1.5">
          {PRESET_IDS.map((id) => {
            const preset = PRESETS[id];
            const meta = PRESET_DESCRIPTIONS[id];
            const active = activePresetId === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`preset-${id}`}
                aria-pressed={active}
                onClick={() => {
                  setGenMeta(null);
                  setGenError(null);
                  onSelectPreset(id);
                }}
                className={`min-h-[44px] w-full rounded-xl border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-sky-400/70 bg-sky-500/12 text-slate-100'
                    : 'border-slate-800 bg-[#111822] text-slate-300 hover:border-slate-700 hover:bg-[#16202e]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{meta.title}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                    {preset.spec.nodes.length}노드
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">{meta.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Natural Language Generation */}
      <section aria-labelledby="generate-heading" className="space-y-2 border-t border-slate-800/80 pt-3.5">
        <div className="flex items-center justify-between">
          <h2 id="generate-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            자연어 아키텍처 생성
          </h2>
          <span className="text-[10px] text-slate-500">Gemini · Zod 검증</span>
        </div>

        <form onSubmit={handleGenerate} className="space-y-2">
          <label htmlFor="nl-prompt" className="sr-only">
            아키텍처 설명 프롬프트
          </label>
          <textarea
            id="nl-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="예: 100만 DAU 동영상 스트리밍 서비스. CDN, API, Redis 캐시, Kafka 트랜스코딩 워커 구성"
            className="w-full resize-none rounded-xl border border-slate-800 bg-[#0d131c] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={generating}
            data-testid="generate-submit"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>아키텍처 생성·검증 중...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>아키텍처 생성</span>
              </>
            )}
          </button>
        </form>

        {genMeta && !genError && (
          <div
            data-testid="generate-meta"
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-200"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">생성 및 7대 불변식 통과</span>
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px]">
                캐시 {genMeta.cache} · 교정 {genMeta.corrections}회
              </span>
            </div>
            {genMeta.sources.length > 0 && (
              <div className="mt-1 text-[10px] text-emerald-300/80">
                참고 패턴 {genMeta.sources.length}건 ({genMeta.sources.map((s) => s.title).join(', ')})
              </div>
            )}
          </div>
        )}

        {genError && (
          <div
            role="alert"
            data-testid="generate-error"
            className="rounded-lg border border-rose-500/40 bg-rose-950/35 px-2.5 py-2 text-[11px] text-rose-200"
          >
            <div className="flex items-start gap-1.5 font-semibold">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{genError.title}</span>
            </div>
            <p className="mt-1 text-rose-200/85">{genError.detail}</p>
            {genError.issues.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[10px] text-rose-300">
                {genError.issues.map((iss, idx) => (
                  <li key={`${iss.code}-${idx}`}>
                    [{iss.code}] {iss.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Workload Sliders */}
      <section aria-labelledby="workload-heading" className="space-y-3 border-t border-slate-800/80 pt-3.5">
        <div className="flex items-center justify-between">
          <h2 id="workload-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Sliders className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            워크로드 제어
          </h2>
          <span className="text-[10px] text-slate-500">브라우저 즉시 계산</span>
        </div>

        {/* Peak TPS Readout */}
        <div className="flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2">
          <span className="flex items-center gap-1.5 text-xs text-sky-200">
            <TrendingUp className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            계산된 Peak TPS
          </span>
          <span data-testid="control-peak-tps" className="text-sm font-bold tabular-nums text-sky-100">
            {formatTps(peakTps)} req/s
          </span>
        </div>

        {/* DAU Log Scale Slider */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="slider-dau" className="text-xs font-medium text-slate-200">
              DAU (로그 스케일)
            </label>
            <span className="text-xs font-bold tabular-nums text-sky-300">
              {formatDauKorean(workload.dau)}{' '}
              <span className="text-[10px] font-normal text-slate-400">({workload.dau.toLocaleString('ko-KR')})</span>
            </span>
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
          <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
            <span>1천</span>
            <span>10만</span>
            <span>1천만</span>
            <span>1억</span>
          </div>
        </div>

        {/* Peak Factor Slider */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="slider-peak" className="text-xs font-medium text-slate-200">
              피크 배수
            </label>
            <span className="text-xs font-bold tabular-nums text-slate-100">{workload.peakFactor.toFixed(1)}×</span>
          </div>
          <input
            id="slider-peak"
            data-testid="slider-peak"
            type="range"
            min={1}
            max={20}
            step={0.5}
            value={workload.peakFactor}
            onChange={(e) => onChangeWorkload({ ...workload, peakFactor: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
            <span>1×</span>
            <span>10×</span>
            <span>20×</span>
          </div>
        </div>

        {/* Cache Hit Rate Slider */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="slider-cache-hit" className="text-xs font-medium text-slate-200">
              캐시 히트율
            </label>
            <span className="text-xs font-bold tabular-nums text-amber-300">
              {Math.round(workload.cacheHitRate * 100)}%
            </span>
          </div>
          <input
            id="slider-cache-hit"
            data-testid="slider-cache-hit"
            type="range"
            min={0}
            max={0.99}
            step={0.01}
            value={workload.cacheHitRate}
            onChange={(e) => onChangeWorkload({ ...workload, cacheHitRate: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
            <span>0%</span>
            <span>50%</span>
            <span>99%</span>
          </div>
        </div>
      </section>

      {/* Live Deterministic Diagnosis */}
      <section aria-labelledby="diagnosis-heading" className="space-y-2 border-t border-slate-800/80 pt-3.5">
        <div className="flex items-center justify-between">
          <h2 id="diagnosis-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            실시간 자동 진단
          </h2>
          <span className="text-[10px] font-mono text-slate-500">{spec.name}</span>
        </div>
        <div className="space-y-1.5" data-testid="diagnosis-list">
          {diagnoses.map((d, idx) => {
            const info = DIAGNOSIS_LABELS[d.code];
            const firstNode = d.nodeIds[0];
            const tone =
              info.severity === 'critical'
                ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                : info.severity === 'warn'
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-emerald-500/35 bg-emerald-950/25 text-emerald-200';
            return (
              <div key={`${d.code}-${idx}`} className={`rounded-lg border px-2.5 py-2 text-xs ${tone}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    {info.severity === 'ok' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {info.label}
                  </span>
                  {firstNode && (
                    <button
                      type="button"
                      onClick={() => onSelectNode(firstNode)}
                      className="rounded border border-current/30 px-1.5 py-0.5 text-[10px] hover:bg-white/10"
                    >
                      노드 보기
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] opacity-90">{d.message}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
