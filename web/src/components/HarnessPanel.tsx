import { useState } from 'react';
import type { HarnessRun } from '@shared/api/contracts';
import type { ArchSpec, PatchOp, Workload } from '@shared/dsl';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { ApiClientError, apiApproveHarness, apiStartHarness, describeApiError } from '../lib/api';
import {
  formatAvailability,
  formatDateTime,
  formatMs,
  formatPercent,
  formatUsd,
  HARNESS_STATE_LABELS,
  MQ_ENGINE_LABELS,
  TIER_LABELS,
} from '../lib/format';

interface HarnessPanelProps {
  spec: ArchSpec;
  workload: Workload;
  killed: string[];
  run: HarnessRun | null;
  approvalToken: string | null;
  canvasSignature: string;
  harnessBaselineSig: string | null;
  isStale: boolean;
  verifiedSkippedStale: boolean;
  getLatestCanvasSignature: () => string;
  onUpdateHarnessState: (run: HarnessRun | null, approvalToken: string | null, baselineSig?: string | null) => void;
  onApplyVerifiedSpec: (nextSpec: ArchSpec, expectedBaselineSig: string) => boolean;
}

function formatPatchOp(op: PatchOp, baseSpec: ArchSpec): { badge: string; tone: string; summary: string } {
  switch (op.op) {
    case 'add_node':
      return {
        badge: '+ ADD NODE',
        tone: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200',
        summary: `${op.node.label} (${op.node.id}, ${op.node.type}, ${TIER_LABELS[op.node.tier]}×${op.node.replicas})`,
      };
    case 'remove_node':
      return {
        badge: '- DEL NODE',
        tone: 'border-rose-500/35 bg-rose-500/10 text-rose-200',
        summary: `노드 제거: ${op.nodeId}`,
      };
    case 'add_edge':
      return {
        badge: '+ ADD EDGE',
        tone: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200',
        summary: `${op.edge.source} → ${op.edge.target} (${op.edge.mode})`,
      };
    case 'remove_edge':
      return {
        badge: '- DEL EDGE',
        tone: 'border-rose-500/35 bg-rose-500/10 text-rose-200',
        summary: `엣지 제거: ${op.edgeId}`,
      };
    case 'update_node': {
      const existing = baseSpec.nodes.find((n) => n.id === op.nodeId);
      const parts: string[] = [];
      if (op.changes.tier) {
        const before = existing ? TIER_LABELS[existing.tier] : '?';
        parts.push(`티어 ${before} → ${TIER_LABELS[op.changes.tier]}`);
      }
      if (op.changes.replicas !== undefined) {
        const before = existing ? existing.replicas : '?';
        parts.push(`레플리카 ${before} → ${op.changes.replicas}`);
      }
      if (op.changes.mqEngine) {
        const before = existing && existing.type === 'mq' ? MQ_ENGINE_LABELS[existing.meta.engine] : '?';
        parts.push(`엔진 ${before} → ${MQ_ENGINE_LABELS[op.changes.mqEngine]}`);
      }
      return {
        badge: '~ UPDATE',
        tone: 'border-sky-500/35 bg-sky-500/10 text-sky-200',
        summary: `${existing ? `${existing.label} (${op.nodeId})` : op.nodeId}: ${parts.join(', ')}`,
      };
    }
  }
}

function shouldDiscardTokenOnError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  return (
    err.status === 401 ||
    err.status === 409 ||
    err.status === 404 ||
    err.code === 'UNAUTHORIZED' ||
    err.code === 'CONFLICT' ||
    err.code === 'NOT_FOUND'
  );
}

export function HarnessPanel({
  spec,
  workload,
  killed,
  run,
  approvalToken,
  canvasSignature,
  harnessBaselineSig,
  isStale,
  verifiedSkippedStale,
  getLatestCanvasSignature,
  onUpdateHarnessState,
  onApplyVerifiedSpec,
}: HarnessPanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof describeApiError> | null>(null);

  const handleStart = async () => {
    const startedSig = canvasSignature;
    setBusy(true);
    setError(null);
    try {
      const res = await apiStartHarness(spec, workload, killed);
      const nextToken = res.run.state === 'AWAITING_APPROVAL' ? res.approvalToken : null;
      onUpdateHarnessState(res.run, nextToken, startedSig);
      if (res.run.state === 'VERIFIED' && res.run.resultSpec) {
        onApplyVerifiedSpec(res.run.resultSpec, startedSig);
      }
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!run || !approvalToken) return;
    const expectedBaselineSig = harnessBaselineSig ?? canvasSignature;
    if (decision === 'approve' && getLatestCanvasSignature() !== expectedBaselineSig) {
      return;
    }

    const tokenToSend = approvalToken;
    setBusy(true);
    setError(null);
    try {
      const res = await apiApproveHarness({
        runId: run.id,
        approvalToken: tokenToSend,
        decision,
      });
      const nextToken = res.run.state === 'AWAITING_APPROVAL' && res.approvalToken ? res.approvalToken : null;
      onUpdateHarnessState(res.run, nextToken);
      if (res.run.state === 'VERIFIED' && res.run.resultSpec) {
        onApplyVerifiedSpec(res.run.resultSpec, expectedBaselineSig);
      }
    } catch (err) {
      if (shouldDiscardTokenOnError(err)) {
        onUpdateHarnessState(run, null);
      }
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3.5 overflow-y-auto p-3.5" data-testid="harness-panel">
      {/* Start Header */}
      <div className="rounded-xl border border-slate-800 bg-[#111822] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-slate-100">Agent 자가 치유 하네스 (HITL)</h3>
            <p className="mt-1 text-[11px] text-slate-400">
              진단 → Vectorize 근거 검색 → 패치 제안 → 1회용 승인 토큰 검증 → 재시뮬레이션 및 회귀 롤백.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleStart}
          disabled={busy}
          data-testid="harness-start-btn"
          className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>하네스 실행 중...</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>{run ? '현재 상태로 하네스 다시 실행' : '자가 치유 분석 시작'}</span>
            </>
          )}
        </button>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          data-testid="harness-error"
          className="rounded-xl border border-rose-500/45 bg-rose-950/35 p-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-1.5 font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{error.title}</span>
          </div>
          <p className="mt-1 text-[11px] text-rose-200/85">{error.detail}</p>
        </div>
      )}

      {/* VERIFIED Banner */}
      {run?.state === 'VERIFIED' && !verifiedSkippedStale && (
        <div
          data-testid="harness-verified"
          className="rounded-xl border border-emerald-500/45 bg-emerald-950/30 p-3.5 text-xs text-emerald-100"
        >
          <div className="flex items-center gap-2 font-bold text-emerald-300">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>검증 완료 (VERIFIED) — 캔버스에 적용됨</span>
          </div>
          <p className="mt-1 text-[11px] text-emerald-200/90">
            회귀 가드를 통과한 아키텍처가 캔버스에 자동 반영되었습니다.
          </p>
        </div>
      )}

      {/* VERIFIED Skipped Because Canvas Changed In-Flight */}
      {run?.state === 'VERIFIED' && verifiedSkippedStale && (
        <div
          role="alert"
          data-testid="harness-verified-stale"
          className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3.5 text-xs text-amber-100"
        >
          <div className="flex items-center gap-2 font-bold text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>현재 캔버스와 기준 스펙이 다릅니다</span>
          </div>
          <p className="mt-1 text-[11px] text-amber-200/90">
            요청 진행 중 캔버스가 변경되어 VERIFIED 결과를 덮어쓰지 않았습니다. 최신 캔버스가 유지됩니다.
          </p>
        </div>
      )}

      {/* FAILED_SAFE Banner */}
      {run?.state === 'FAILED_SAFE' && (
        <div
          data-testid="harness-failed-safe"
          className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3.5 text-xs text-amber-100"
        >
          <div className="flex items-center gap-2 font-bold text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>안전 중단 (FAILED_SAFE)</span>
          </div>
          <p className="mt-1.5 font-medium text-amber-100">
            사유: {run.failureReason ?? '패치 적용이 중단되었습니다.'}
          </p>
          <p className="mt-1 text-[11px] text-amber-200/85">
            원본 아키텍처가 변경 없이 안전하게 유지되었습니다.
          </p>
        </div>
      )}

      {/* HITL Approval / Rejection Card */}
      {run?.state === 'AWAITING_APPROVAL' && run.patch && (
        <section
          key={`${run.id}-${run.attempt}`}
          data-testid="hitl-approval-card"
          aria-label="HITL 패치 승인 카드"
          className="space-y-3 rounded-xl border border-sky-500/50 bg-[#0e1927] p-3.5 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-200">
              HITL 승인 요청 · 시도 #{run.attempt}
            </span>
            <span className="text-[10px] text-slate-400">1회용 토큰 메모리 보관</span>
          </div>

          {isStale && (
            <div
              role="alert"
              data-testid="hitl-stale-warning"
              className="rounded-lg border border-amber-500/50 bg-amber-950/35 p-2.5 text-[11px] text-amber-100"
            >
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>현재 캔버스와 기준 스펙이 다릅니다</span>
              </div>
              <p className="mt-1 text-amber-200/90">
                최신 캔버스를 보호하기 위해 승인이 비활성화되었습니다. 거절하거나 현재 상태로 하네스를 다시 실행하세요.
              </p>
            </div>
          )}

          {/* Title & Rationale */}
          <div>
            <h4 className="text-sm font-bold text-slate-100">{run.patch.title}</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">{run.patch.rationale}</p>
          </div>

          {/* Patch Ops Diff */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              패치 변경사항 ({run.patch.ops.length}건)
            </div>
            <ul className="space-y-1.5" data-testid="hitl-patch-ops">
              {run.patch.ops.map((op, idx) => {
                const formatted = formatPatchOp(op, run.spec);
                return (
                  <li
                    key={idx}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${formatted.tone}`}
                  >
                    <span className="mr-1.5 font-mono text-[10px] font-bold">{formatted.badge}</span>
                    <span>{formatted.summary}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* RAG Evidence Sources */}
          {run.sources.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                RAG 근거 출처 ({run.sources.length})
              </div>
              <ul className="space-y-1.5" data-testid="hitl-rag-sources">
                {run.sources.map((src) => (
                  <li
                    key={src.id}
                    className="rounded-lg border border-slate-800 bg-[#0b111a] px-2.5 py-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">{src.title}</span>
                      <span className="rounded bg-teal-500/15 px-1.5 py-0.5 font-mono text-[10px] text-teal-300 tabular-nums">
                        유사도 {(src.score * 100).toFixed(1)}%
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-400">{src.snippet}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Delta Before / After & Regressions */}
          {run.delta && (
            <div className="space-y-2" data-testid="hitl-delta">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  시뮬레이션 예상 효과 (Delta)
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    run.delta.verdict === 'improved'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : run.delta.verdict === 'regressed'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {run.delta.verdict === 'improved'
                    ? '개선됨'
                    : run.delta.verdict === 'regressed'
                      ? '회귀 감지'
                      : '변화 없음'}
                </span>
              </div>

              <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0b111a] text-[11px] tabular-nums">
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-slate-400">가용성</span>
                  <span className="flex items-center gap-1 text-slate-200">
                    {formatAvailability(run.delta.before.availability)}
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className={run.delta.delta.availability >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                      {formatAvailability(run.delta.after.availability)}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-slate-400">p95 지연</span>
                  <span className="flex items-center gap-1 text-slate-200">
                    {formatMs(run.delta.before.p95Ms)}
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className={run.delta.delta.p95Ms <= 0 ? 'text-emerald-300' : 'text-amber-300'}>
                      {formatMs(run.delta.after.p95Ms)}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-slate-400">SPOF 수</span>
                  <span className="flex items-center gap-1 text-slate-200">
                    {run.delta.before.spofCount}개
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className={run.delta.delta.spofCount <= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                      {run.delta.after.spofCount}개
                    </strong>
                  </span>
                </div>
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-slate-400">최대 포화도</span>
                  <span className="flex items-center gap-1 text-slate-200">
                    {formatPercent(run.delta.before.maxUtilization, 1)}
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong>{formatPercent(run.delta.after.maxUtilization, 1)}</strong>
                  </span>
                </div>
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-slate-400">월 비용</span>
                  <span className="flex items-center gap-1 text-slate-200">
                    {formatUsd(run.delta.before.monthlyUsd)}
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong>{formatUsd(run.delta.after.monthlyUsd)}</strong>
                  </span>
                </div>
              </div>

              {run.delta.regressions.length > 0 && (
                <div
                  data-testid="hitl-regressions"
                  className="rounded-lg border border-rose-500/45 bg-rose-950/35 p-2.5 text-[11px] text-rose-200"
                >
                  <div className="flex items-center gap-1 font-bold text-rose-300">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    회귀 경고 ({run.delta.regressions.length}건)
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {run.delta.regressions.map((reg, idx) => (
                      <li key={`${reg.code}-${idx}`}>
                        [{reg.code}] {reg.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Approve / Reject Actions */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={busy || !approvalToken || isStale}
              data-testid="hitl-approve-btn"
              onClick={() => handleDecision('approve')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>승인 및 적용</span>
            </button>
            <button
              type="button"
              disabled={busy || !approvalToken}
              data-testid="hitl-reject-btn"
              onClick={() => handleDecision('reject')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              <span>거절</span>
            </button>
          </div>
        </section>
      )}

      {/* State Timeline */}
      {run && run.steps.length > 0 && (
        <section aria-labelledby="timeline-heading" className="space-y-2 rounded-xl border border-slate-800 bg-[#111822] p-3.5">
          <div className="flex items-center justify-between">
            <h4 id="timeline-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              실행 상태 타임라인
            </h4>
            <span className="font-mono text-[10px] text-slate-500">
              현재: {HARNESS_STATE_LABELS[run.state]}
            </span>
          </div>
          <ol className="space-y-2" data-testid="harness-timeline">
            {run.steps.map((step, idx) => {
              const isLast = idx === run.steps.length - 1;
              const dotColor =
                step.state === 'VERIFIED'
                  ? 'bg-emerald-400'
                  : step.state === 'FAILED_SAFE' || step.state === 'ROLLING_BACK'
                    ? 'bg-amber-400'
                    : step.state === 'AWAITING_APPROVAL'
                      ? 'bg-sky-400'
                      : 'bg-slate-400';
              return (
                <li key={`${step.state}-${step.attempt}-${idx}`} className="flex gap-2.5 text-xs">
                  <div className="flex flex-col items-center">
                    <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dotColor}`} />
                    {!isLast && <span className="mt-1 h-full w-px bg-slate-800" />}
                  </div>
                  <div className="min-w-0 flex-1 pb-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-slate-200">
                        {HARNESS_STATE_LABELS[step.state]}
                        <span className="ml-1.5 font-mono text-[10px] font-normal text-slate-400">
                          시도 #{step.attempt}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {formatDateTime(step.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">{step.detail}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
