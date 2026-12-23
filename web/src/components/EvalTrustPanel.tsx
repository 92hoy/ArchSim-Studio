import { useCallback, useEffect, useState } from 'react';
import { EVAL_GATES, type EvalResponse } from '@shared/api/contracts';
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiGetEval, describeApiError } from '../lib/api';
import { formatDateTime, formatPercent } from '../lib/format';

interface MetricCardDef {
  key: keyof typeof EVAL_GATES;
  label: string;
  gateLabel: string;
  value: number;
  passed: boolean;
}

export function EvalTrustPanel() {
  const [data, setData] = useState<EvalResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ReturnType<typeof describeApiError> | null>(null);

  const loadEval = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiGetEval();
      setData(res);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEval();
  }, [loadEval]);

  const latest = data?.latest ?? null;

  const metricCards: MetricCardDef[] = latest
    ? [
        {
          key: 'schemaValidity',
          label: '스키마 유효성',
          gateLabel: `기준 ≥ ${formatPercent(EVAL_GATES.schemaValidity, 0)}`,
          value: latest.metrics.schemaValidity,
          passed: latest.metrics.schemaValidity >= EVAL_GATES.schemaValidity,
        },
        {
          key: 'diagnosisAccuracy',
          label: '진단 정확도',
          gateLabel: `기준 ≥ ${formatPercent(EVAL_GATES.diagnosisAccuracy, 0)}`,
          value: latest.metrics.diagnosisAccuracy,
          passed: latest.metrics.diagnosisAccuracy >= EVAL_GATES.diagnosisAccuracy,
        },
        {
          key: 'hallucinationRate',
          label: '수치 환각률',
          gateLabel: `기준 ≤ ${formatPercent(EVAL_GATES.hallucinationRate, 0)}`,
          value: latest.metrics.hallucinationRate,
          passed: latest.metrics.hallucinationRate <= EVAL_GATES.hallucinationRate,
        },
        {
          key: 'guardrailPassRate',
          label: '가드레일 통과율',
          gateLabel: `기준 ≥ ${formatPercent(EVAL_GATES.guardrailPassRate, 0)}`,
          value: latest.metrics.guardrailPassRate,
          passed: latest.metrics.guardrailPassRate >= EVAL_GATES.guardrailPassRate,
        },
      ]
    : [];

  return (
    <div className="flex h-full flex-col gap-3.5 overflow-y-auto p-3.5" data-testid="eval-trust-panel">
      {/* Header + Refresh */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">AI 신뢰 · Eval 리포트</h3>
          <p className="text-[11px] text-slate-400">골든 시나리오 28건 자동 평가 게이트</p>
        </div>
        <button
          type="button"
          onClick={loadEval}
          disabled={loading}
          aria-label="Eval 리포트 새로고침"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-[#111822] px-3 py-2 text-xs font-medium text-slate-200 hover:border-sky-500/50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>새로고침</span>
        </button>
      </div>

      {/* API Error */}
      {error && (
        <div
          role="alert"
          data-testid="eval-error"
          className="rounded-xl border border-rose-500/40 bg-rose-950/35 p-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-1.5 font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{error.title}</span>
          </div>
          <p className="mt-1 text-[11px] text-rose-200/85">{error.detail}</p>
        </div>
      )}

      {/* Empty State when latest === null */}
      {!error && data && latest === null && (
        <div
          data-testid="eval-empty"
          className="rounded-xl border border-dashed border-slate-700 bg-[#111822] p-4 text-center"
        >
          <div className="text-xs font-semibold text-slate-200">아직 기록된 Eval 결과가 없습니다</div>
          <p className="mt-1 text-[11px] text-slate-400">
            GitHub Actions 오프라인 평가 또는 Live Gemini 평가를 실행하고 `/api/eval`로 전송하면 이곳에 4대 품질 게이트가 표시됩니다.
          </p>
        </div>
      )}

      {/* Latest Eval Report */}
      {latest && (
        <div className="space-y-3" data-testid="eval-latest">
          {/* Explicit offline-mock notice */}
          {latest.mode === 'offline-mock' && (
            <div
              data-testid="eval-offline-mock-notice"
              className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 text-xs text-amber-100"
            >
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>offline-mock 모드 — 실제 LLM 품질 측정이 아님</span>
              </div>
              <p className="mt-1 text-[11px] text-amber-200/85">
                결정론적 스키마·시뮬레이터·회귀 가드레일 파이프라인 검증 결과이며, 실제 Gemini 추론 품질을 대변하지 않습니다.
              </p>
            </div>
          )}

          {/* Summary Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#111822] px-3 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              {latest.passed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-400" aria-hidden="true" />
              )}
              <span className={`font-bold ${latest.passed ? 'text-emerald-300' : 'text-rose-300'}`}>
                {latest.passed ? '전체 게이트 통과' : '게이트 미달'}
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                {latest.mode}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              {latest.total}건 · {formatDateTime(latest.createdAt)}
            </div>
          </div>

          {/* 4 Metric Gate Cards */}
          <div className="grid grid-cols-2 gap-2">
            {metricCards.map((m) => (
              <div
                key={m.key}
                data-testid={`eval-metric-${m.key}`}
                className={`rounded-xl border p-2.5 ${
                  m.passed
                    ? 'border-emerald-500/35 bg-emerald-950/15'
                    : 'border-rose-500/45 bg-rose-950/25'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] text-slate-300">
                  <span>{m.label}</span>
                  {m.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                  )}
                </div>
                <div className={`mt-1 text-base font-bold tabular-nums ${m.passed ? 'text-emerald-200' : 'text-rose-200'}`}>
                  {formatPercent(m.value, 1)}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">{m.gateLabel}</div>
              </div>
            ))}
          </div>

          {latest.judgeScore !== null && (
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#111822] px-3 py-2 text-xs">
              <span className="text-slate-400">LLM Judge 점수</span>
              <span className="font-bold tabular-nums text-sky-300">{formatPercent(latest.judgeScore, 1)}</span>
            </div>
          )}

          {latest.failures.length > 0 && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/20 p-3 text-xs">
              <div className="font-semibold text-rose-300">실패 시나리오 ({latest.failures.length})</div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-rose-200/90">
                {latest.failures.map((f, idx) => (
                  <li key={`${f.scenarioId}-${idx}`} className="font-mono">
                    {f.scenarioId}: {f.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data && data.history.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                최근 Eval 이력 ({data.history.length})
              </div>
              <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#111822] text-[11px]">
                {data.history.slice(0, 5).map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${item.passed ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                      <span className="font-mono text-slate-300">{item.mode}</span>
                    </div>
                    <span className="text-slate-400 tabular-nums">{formatDateTime(item.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Trust Architecture Principles */}
      <section aria-labelledby="trust-principles-heading" className="space-y-2 border-t border-slate-800/80 pt-3.5">
        <h4 id="trust-principles-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          신뢰 경계 · 안전 설계 원리
        </h4>

        <div className="rounded-xl border border-slate-800 bg-[#111822] p-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-amber-300">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Fail-Closed 근거 검증</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Vectorize 패턴 최고 유사도가 0.65 미만이거나 바인딩·API 키가 없으면 패치를 억지로 생성하지 않고 즉시 안전 중단(FAILED_SAFE)합니다.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111822] p-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-sky-300">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>HITL 1회용 승인 토큰 · 자동 롤백</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            모든 AI 패치는 256-bit 1회용 토큰(DB에는 SHA-256 해시만 저장)으로 사용자 승인을 거쳐야 하며, 가용성 하락·p95 10% 악화·SPOF 증가 시 원본으로 자동 롤백합니다.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111822] p-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-emerald-300">
            <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>수치 환각 원천 차단</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            LLM은 토폴로지·티어·레플리카만 생성하며, TPS·M/M/1 지연·가용성·SPOF·월 비용은 모두 단일 진실 원천인 결정론적 shared/simulator가 계산합니다.
          </p>
        </div>
      </section>
    </div>
  );
}
