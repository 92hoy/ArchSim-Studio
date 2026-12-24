import type { HarnessRun } from '@shared/api/contracts';
import type { ArchSpec, PatchOp } from '@shared/dsl';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { describeApiError } from '../lib/api';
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
import { computeHarnessStepper, type PendingHarnessAction } from '../lib/harnessStepper';

interface HarnessPanelProps {
  run: HarnessRun | null;
  hasApprovalToken: boolean;
  isStale: boolean;
  verifiedSkippedStale: boolean;
  pendingAction: PendingHarnessAction;
  error: ReturnType<typeof describeApiError> | null;
  onStart: () => void;
  onOpenPatterns: () => void;
  onDecision: (decision: 'approve' | 'reject') => void;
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

export function HarnessPanel({
  run,
  hasApprovalToken,
  isStale,
  verifiedSkippedStale,
  pendingAction,
  error,
  onStart,
  onOpenPatterns,
  onDecision,
}: HarnessPanelProps) {
  const busy = pendingAction !== null;
  const stepper = computeHarnessStepper(run, pendingAction);
  const hadRollbackOrRetry = Boolean(
    run &&
      (run.attempt > 0 || run.steps.some((s) => s.state === 'ROLLING_BACK' || s.state === 'RETRYING')),
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 overflow-y-auto p-3.5" data-testid="harness-panel">
      {/* 4-Stage Stepper: 진단 → 근거 검색 → 승인 대기 → 검증 완료 */}
      <nav aria-label="AI 자동 개선 진행 단계" data-testid="harness-stepper" className="rounded-xl border border-slate-800 bg-raised p-3">
        <ol className="grid grid-cols-4 gap-1.5">
          {stepper.map((item) => {
            const pillTone =
              item.status === 'done'
                ? 'border-emerald-500/45 bg-emerald-500/18 text-emerald-200'
                : item.status === 'active'
                  ? 'border-sky-400/70 bg-sky-500/18 text-sky-100'
                  : item.status === 'failed'
                    ? 'border-amber-500/55 bg-amber-500/18 text-amber-200'
                    : 'border-slate-800 bg-page text-slate-500';
            return (
              <li
                key={item.id}
                data-testid={`stepper-step-${item.id}`}
                data-status={item.status}
                aria-current={item.status === 'active' ? 'step' : undefined}
                className={`flex flex-col items-center justify-center rounded-lg border px-1.5 py-2 text-center ${pillTone}`}
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full border border-current/35 text-2xs font-bold">
                  {item.status === 'done' ? (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  ) : item.status === 'active' && busy ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : item.status === 'failed' ? (
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    item.stepNumber
                  )}
                </span>
                <span className="mt-1 truncate text-2xs font-semibold leading-tight">{item.label}</span>
              </li>
            );
          })}
        </ol>

        <button
          type="button"
          onClick={onStart}
          disabled={busy}
          data-testid="harness-start-btn"
          className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-chalk px-3 py-2 text-sm font-bold text-ink hover:bg-chalk-soft disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pendingAction === 'starting' ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>문제와 근거를 찾는 중</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>{run ? '현재 상태로 다시 분석하기' : 'AI 자동 개선 시작'}</span>
            </>
          )}
        </button>
      </nav>

      {!run && !error && !busy && (
        <div className="space-y-3 px-1 text-sm leading-relaxed text-slate-200">
          <p>AI가 약한 곳을 찾고, 설계 패턴에서 근거를 골라 고칠 방법을 제안합니다. 승인하기 전에는 설계도를 바꾸지 않습니다.</p>
          <p>적용한 뒤 다시 계산해서 더 나빠졌으면 자동으로 되돌립니다.</p>
          <button type="button" onClick={onOpenPatterns} className="min-h-[40px] text-xs font-bold text-chalk underline underline-offset-2">
            AI가 참고하는 설계 패턴 보기
          </button>
        </div>
      )}

      {/* Friendly Error Banner (503 / 429 / 422 / network / auth) */}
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
          <p className="mt-1 text-2xs leading-relaxed text-rose-200/90">{error.detail}</p>
        </div>
      )}

      {/* Rollback / Retry Plain-Korean Notice */}
      {hadRollbackOrRetry && run && run.state !== 'FAILED_SAFE' && (
        <div
          data-testid="harness-retry-notice"
          className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-3 text-xs text-sky-100"
        >
          <div className="flex items-center gap-1.5 font-semibold text-sky-300">
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>자동 롤백 후 안전한 대안으로 재시도 (시도 #{run.attempt})</span>
          </div>
          <p className="mt-1 text-2xs text-sky-200/85">
            이전 제안에서 성능 저하(회귀)가 감지되어 원본으로 되돌린 뒤 새 패치를 준비했습니다.
          </p>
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
            <span>검증을 통과해 설계도에 반영했습니다 (VERIFIED)</span>
          </div>
          <p className="mt-1 text-2xs text-emerald-200/90">
            다시 계산한 결과 나빠진 지표가 없습니다. 되돌리기 버튼으로 취소할 수 있습니다.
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
          <p className="mt-1 text-2xs text-amber-200/90">
            승인 처리 중 캔버스가 변경되어 이전 개선안으로 덮어쓰지 않았습니다. 최신 캔버스가 안전하게 유지됩니다.
          </p>
        </div>
      )}

      {/* FAILED_SAFE Plain-Korean Banner */}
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
            사유: {run.failureReason ?? '안전 기준을 만족하지 못해 자동 개선을 멈췄습니다.'}
          </p>
          <p className="mt-1 text-2xs text-amber-200/85">
            원본 아키텍처가 변경 없이 안전하게 유지되었습니다.
          </p>
        </div>
      )}

      {/* HITL Approval Card */}
      {run?.state === 'AWAITING_APPROVAL' && run.patch && (
        <section
          key={`${run.id}-${run.attempt}`}
          data-testid="hitl-approval-card"
          aria-label="HITL 패치 승인 카드"
          className="space-y-3 rounded-xl border border-sky-500/50 bg-panel p-3.5 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/20 px-2 py-0.5 text-2xs font-bold text-sky-200">
              승인 대기, 시도 #{run.attempt}
            </span>
            <span className="text-2xs text-slate-400">승인은 한 번만 쓸 수 있습니다</span>
          </div>

          {isStale && (
            <div
              role="alert"
              data-testid="hitl-stale-warning"
              className="rounded-lg border border-amber-500/50 bg-amber-950/35 p-2.5 text-2xs text-amber-100"
            >
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>현재 캔버스와 기준 스펙이 다릅니다</span>
              </div>
              <p className="mt-1 text-amber-200/90">
                방금 수정한 캔버스를 보호하기 위해 승인을 잠갔습니다. 거절하거나 현재 상태로 다시 분석해 주세요.
              </p>
            </div>
          )}

          {/* Title & Rationale */}
          <div>
            <h4 className="text-sm font-bold text-slate-100">{run.patch.title}</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">{run.patch.rationale}</p>
          </div>

          {/* Before / After KPI Delta Comparison Card */}
          {run.delta && (
            <div className="space-y-2" data-testid="hitl-delta">
              <div className="flex items-center justify-between">
                <span className="text-2xs font-semibold text-slate-400">
                  개선 전 / 후 KPI 비교
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-2xs font-bold ${
                    run.delta.verdict === 'improved'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : run.delta.verdict === 'regressed'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {run.delta.verdict === 'improved'
                    ? '개선 확인'
                    : run.delta.verdict === 'regressed'
                      ? '회귀 감지'
                      : '변화 없음'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-2xs tabular-nums">
                <div className="rounded-lg border border-slate-800 bg-page p-2">
                  <div className="text-2xs text-slate-400">p95 지연</div>
                  <div className="mt-0.5 flex items-center gap-1 text-slate-300">
                    <span>{formatMs(run.delta.before.p95Ms)}</span>
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className={run.delta.delta.p95Ms <= 0 ? 'text-emerald-300' : 'text-amber-300'}>
                      {formatMs(run.delta.after.p95Ms)}
                    </strong>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-page p-2">
                  <div className="text-2xs text-slate-400">가용성</div>
                  <div className="mt-0.5 flex items-center gap-1 text-slate-300">
                    <span>{formatAvailability(run.delta.before.availability)}</span>
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className={run.delta.delta.availability >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                      {formatAvailability(run.delta.after.availability)}
                    </strong>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-page p-2">
                  <div className="text-2xs text-slate-400">SPOF 수</div>
                  <div className="mt-0.5 flex items-center gap-1 text-slate-300">
                    <span>{run.delta.before.spofCount}개</span>
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className={run.delta.delta.spofCount <= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                      {run.delta.after.spofCount}개
                    </strong>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-page p-2">
                  <div className="text-2xs text-slate-400">월 비용</div>
                  <div className="mt-0.5 flex items-center gap-1 text-slate-300">
                    <span>{formatUsd(run.delta.before.monthlyUsd)}</span>
                    <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    <strong className="text-slate-100">{formatUsd(run.delta.after.monthlyUsd)}</strong>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-page px-2.5 py-1.5 text-2xs tabular-nums">
                <span className="text-slate-400">최대 포화도</span>
                <span className="flex items-center gap-1 text-slate-200">
                  {formatPercent(run.delta.before.maxUtilization, 1)}
                  <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                  <strong>{formatPercent(run.delta.after.maxUtilization, 1)}</strong>
                </span>
              </div>

              {run.delta.regressions.length > 0 && (
                <div
                  data-testid="hitl-regressions"
                  className="rounded-lg border border-rose-500/45 bg-rose-950/35 p-2.5 text-2xs text-rose-200"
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

          {/* Patch Ops Diff */}
          <div className="space-y-1.5">
            <div className="text-2xs font-semibold text-slate-400">
              패치 Diff ({run.patch.ops.length}건)
            </div>
            <ul className="space-y-1.5" data-testid="hitl-patch-ops">
              {run.patch.ops.map((op, idx) => {
                const formatted = formatPatchOp(op, run.spec);
                return (
                  <li key={idx} className={`rounded-lg border px-2.5 py-1.5 text-2xs ${formatted.tone}`}>
                    <span className="mr-1.5 font-mono text-2xs font-bold">{formatted.badge}</span>
                    <span>{formatted.summary}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* RAG Evidence Sources */}
          {run.sources.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-2xs font-semibold text-slate-400">
                근거 출처 ({run.sources.length})
              </div>
              <ul className="space-y-1.5" data-testid="hitl-rag-sources">
                {run.sources.map((src) => (
                  <li key={src.id} className="rounded-lg border border-slate-800 bg-page px-2.5 py-2 text-2xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">{src.title}</span>
                      <span className="rounded bg-teal-500/15 px-1.5 py-0.5 font-mono text-2xs text-teal-300 tabular-nums">
                        유사도 {(src.score * 100).toFixed(1)}%
                      </span>
                    </div>
                    <p className="mt-1 text-2xs text-slate-400">{src.snippet}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Approve / Reject Buttons */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={busy || !hasApprovalToken || isStale}
              data-testid="hitl-approve-btn"
              onClick={() => onDecision('approve')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-chalk px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-chalk-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pendingAction === 'approving' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>승인 및 적용</span>
            </button>
            <button
              type="button"
              disabled={busy || !hasApprovalToken}
              data-testid="hitl-reject-btn"
              onClick={() => onDecision('reject')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              <span>거절</span>
            </button>
          </div>
        </section>
      )}

      {/* Execution State Timeline */}
      {run && run.steps.length > 0 && (
        <section aria-labelledby="timeline-heading" className="space-y-2 rounded-xl border border-slate-800 bg-raised p-3">
          <div className="flex items-center justify-between">
            <h4 id="timeline-heading" className="text-2xs font-semibold text-slate-400">
              실행 기록
            </h4>
            <span className="font-mono text-2xs text-slate-400">
              {HARNESS_STATE_LABELS[run.state]}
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
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                    {!isLast && <span className="mt-1 h-full w-px bg-slate-800" />}
                  </div>
                  <div className="min-w-0 flex-1 pb-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-slate-200">
                        {HARNESS_STATE_LABELS[step.state]}
                        <span className="ml-1.5 font-mono text-2xs font-normal text-slate-400">
                          시도 #{step.attempt}
                        </span>
                      </span>
                      <span className="font-mono text-2xs text-slate-500">
                        {formatDateTime(step.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-2xs text-slate-400">{step.detail}</p>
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
