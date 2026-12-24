import { type ReactNode, useEffect, useRef } from 'react';
import type { HarnessRun } from '@shared/api/contracts';
import type { ArchSpec, PatchOp } from '@shared/dsl';
import { AlertTriangle, ArrowLeft, Check, Loader2, Play } from 'lucide-react';
import type { describeApiError } from '../lib/api';
import { formatAvailability, formatDateTime, formatMs, formatPercent, formatUsd, HARNESS_STATE_LABELS, MQ_ENGINE_LABELS, NODE_TYPE_LABELS, TIER_LABELS } from '../lib/format';
import { computeHarnessStepper, type HarnessStepperItem, type PendingHarnessAction } from '../lib/harnessStepper';
import { Button } from './ui';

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
  /** PC 패널에서만 준다. 좁은 화면에서는 창의 닫기가 대신한다. */
  onBack?: () => void;
}

const STEP_TEXT: Record<HarnessStepperItem['id'], { text: string; now: string }> = {
  diagnose: { text: '약한 곳 진단', now: '약한 곳을 찾고 근거를 고르는 중' },
  rag: { text: '설계 패턴에서 근거 찾기', now: '설계 패턴에서 근거 찾는 중' },
  approval: { text: '승인', now: '승인 기다리는 중' },
  verified: { text: '다시 계산해서 확인', now: '다시 계산하는 중' },
};

/** 바뀌는 내용 한 줄. 부품은 id 대신 이름으로 쓴다. */
function describeOp(op: PatchOp, base: ArchSpec, ops: readonly PatchOp[]): { kind: string; text: string } {
  const label = (id: string) => base.nodes.find((n) => n.id === id)?.label ?? ops.flatMap((o) => (o.op === 'add_node' && o.node.id === id ? [o.node.label] : []))[0] ?? id;
  switch (op.op) {
    case 'add_node':
      return { kind: '부품 추가', text: `${op.node.label} (${NODE_TYPE_LABELS[op.node.type]}, ${TIER_LABELS[op.node.tier]} ${op.node.replicas}대)` };
    case 'remove_node':
      return { kind: '부품 삭제', text: label(op.nodeId) };
    case 'add_edge':
      return { kind: '연결 추가', text: `${label(op.edge.source)} → ${label(op.edge.target)}${op.edge.mode === 'async' ? ' (비동기)' : ''}` };
    case 'remove_edge': {
      const e = base.edges.find((x) => x.id === op.edgeId);
      return { kind: '연결 삭제', text: e ? `${label(e.source)} → ${label(e.target)}` : op.edgeId };
    }
    case 'update_node': {
      const was = base.nodes.find((n) => n.id === op.nodeId);
      const parts: string[] = [];
      if (op.changes.tier) parts.push(`${was ? TIER_LABELS[was.tier] : '?'} → ${TIER_LABELS[op.changes.tier]}`);
      if (op.changes.replicas !== undefined) parts.push(`${was?.replicas ?? '?'}대 → ${op.changes.replicas}대`);
      if (op.changes.mqEngine) parts.push(`${was?.type === 'mq' ? MQ_ENGINE_LABELS[was.meta.engine] : '?'} → ${MQ_ENGINE_LABELS[op.changes.mqEngine]}`);
      return { kind: '변경', text: `${label(op.nodeId)} ${parts.join(', ')}` };
    }
  }
}

const NOTICE_TITLE = { ok: 'text-ok-fg', warn: 'text-warn-fg', bad: 'text-bad-fg', 'line-strong': 'text-fg' };
function Notice({ tone, title, testId, alert = false, children }: { tone: 'ok' | 'warn' | 'bad' | 'line-strong'; title: string; testId: string; alert?: boolean; children: ReactNode }) {
  const look = { ok: 'border-ok/60 bg-ok/10', warn: 'border-warn/60 bg-warn/10', bad: 'border-bad/60 bg-bad/10', 'line-strong': 'border-line-strong bg-card' }[tone];
  return (
    <div role={alert ? 'alert' : 'status'} data-testid={testId} className={`rounded-[7px] border p-3 text-xs ${look}`}>
      <p className={`text-sm font-semibold ${NOTICE_TITLE[tone]}`}>{title}</p>
      <div className="mt-0.5 text-fg/85">{children}</div>
    </div>
  );
}

export function HarnessPanel({ run, hasApprovalToken, isStale, verifiedSkippedStale, pendingAction, error, onStart, onOpenPatterns, onDecision, onBack }: HarnessPanelProps) {
  const busy = pendingAction !== null;
  const waiting = run?.state === 'AWAITING_APPROVAL' && run.patch !== null;
  const retried = Boolean(run && run.state !== 'FAILED_SAFE' && (run.attempt > 0 || run.steps.some((s) => s.state === 'ROLLING_BACK' || s.state === 'RETRYING')));
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => backRef.current?.focus({ preventScroll: true }), []);

  return (
    <div className="flex min-h-full flex-col gap-4 p-4" data-testid="harness-panel">
      {onBack && (
        <Button ref={backRef} variant="ghost" icon={ArrowLeft} onClick={onBack} data-testid="harness-back" className="-mb-1 -ml-2 self-start">
          돌아가기
        </Button>
      )}

      <nav aria-label="AI 자동 개선 진행 단계" data-testid="harness-stepper" className="border-b border-line pb-4">
        <ol className="grid gap-2">
          {computeHarnessStepper(run, pendingAction).map((s) => (
            <li key={s.id} data-testid={`stepper-step-${s.id}`} data-status={s.status} aria-current={s.status === 'active' ? 'step' : undefined} className={`flex items-center gap-2.5 text-sm ${s.status === 'active' ? 'font-semibold text-fg' : s.status === 'failed' ? 'text-warn-fg' : 'text-mute'}`}>
              <span className="grid h-4 w-4 shrink-0 place-items-center" aria-hidden="true">
                {s.status === 'done' ? <Check className="h-4 w-4 text-ok-fg" /> : s.status === 'failed' ? <AlertTriangle className="h-4 w-4" /> : s.status === 'active' && busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className={`h-2 w-2 rounded-full ${s.status === 'active' ? 'bg-lane-async' : 'border border-line-strong'}`} />}
              </span>
              {s.status === 'active' ? STEP_TEXT[s.id].now : STEP_TEXT[s.id].text}
              {s.status === 'failed' && <span className="text-2xs">여기서 멈춤</span>}
            </li>
          ))}
        </ol>
      </nav>

      {error && (
        <Notice tone="bad" title={error.title} testId="harness-error" alert>
          {error.detail}
        </Notice>
      )}
      {retried && run && (
        <Notice tone="line-strong" title={`자동 롤백 후 다른 방법으로 재시도 (시도 #${run.attempt})`} testId="harness-retry-notice">
          앞선 제안은 결과가 나빠져 원래대로 되돌렸습니다. 새 제안을 확인해 주세요.
        </Notice>
      )}
      {run?.state === 'VERIFIED' && !verifiedSkippedStale && (
        <Notice tone="ok" title="설계도에 적용했습니다" testId="harness-verified">
          다시 계산한 결과 나빠진 지표가 없습니다. 되돌리기로 취소할 수 있습니다.
        </Notice>
      )}
      {run?.state === 'VERIFIED' && verifiedSkippedStale && (
        <Notice tone="warn" title="현재 캔버스와 기준 스펙이 다릅니다" testId="harness-verified-stale" alert>
          승인하는 사이 설계도가 바뀌어 개선안을 덮어쓰지 않았습니다. 지금 설계도는 그대로입니다.
        </Notice>
      )}
      {run?.state === 'FAILED_SAFE' && (
        <Notice tone="warn" title="개선을 멈췄습니다" testId="harness-failed-safe">
          <p>사유: {run.failureReason ?? '안전 기준을 만족하지 못해 자동 개선을 멈췄습니다.'}</p>
          <p className="mt-1 text-mute">원본 아키텍처가 변경 없이 안전하게 유지되었습니다.</p>
        </Notice>
      )}

      {waiting && run.patch && (
        <section key={`${run.id}-${run.attempt}`} data-testid="hitl-approval-card" aria-label="개선안 승인" className="flex flex-col gap-3.5">
          {isStale && (
            <Notice tone="warn" title="현재 캔버스와 기준 스펙이 다릅니다" testId="hitl-stale-warning" alert>
              제안을 받은 뒤 설계도나 트래픽이 바뀌어 승인을 잠갔습니다. 거절하거나 지금 상태로 다시 분석해 주세요.
            </Notice>
          )}
          <div>
            <h2 className="text-[19px] font-bold leading-snug tracking-tight text-fg">{run.patch.title}</h2>
            <p className="mt-1 text-xs text-mute">{run.patch.rationale}</p>
            {run.attempt > 0 && <p className="mt-1 text-2xs text-mute">시도 #{run.attempt}</p>}
          </div>

          <ul className="grid gap-1.5" data-testid="hitl-patch-ops" aria-label="바뀌는 내용">
            {run.patch.ops.map((op, i) => {
              const { kind, text } = describeOp(op, run.spec, run.patch!.ops);
              return (
                <li key={i} className="rounded-[7px] border border-lane-async/70 bg-lane-async/10 px-3 py-2.5 text-sm font-semibold">
                  {kind !== '변경' && <span className="mr-1.5 text-2xs font-medium text-lane-async">{kind}</span>}
                  {text}
                </li>
              );
            })}
          </ul>

          {run.delta && <DeltaTable delta={run.delta} />}

          {run.sources.length > 0 && (
            <ul className="grid gap-1.5" data-testid="hitl-rag-sources" aria-label="근거로 쓴 설계 패턴">
              {run.sources.map((src) => (
                <li key={src.id} className="rounded-[7px] bg-bg p-3 text-xs">
                  <p className="flex items-baseline justify-between gap-2">
                    <strong className="font-semibold text-fg">{src.title}</strong>
                    <span className="shrink-0 text-2xs text-mute">유사도 {(src.score * 100).toFixed(1)}%</span>
                  </p>
                  <p className="mt-0.5 text-fg/80">{src.snippet}</p>
                </li>
              ))}
            </ul>
          )}

          <div className="sticky bottom-0 -mx-4 grid grid-cols-[1fr_2fr] gap-2 border-t border-line bg-panel px-4 py-3">
            <Button disabled={busy || !hasApprovalToken} state={pendingAction === 'rejecting' ? 'busy' : 'idle'} data-testid="hitl-reject-btn" onClick={() => onDecision('reject')} className="min-h-[44px]">
              거절
            </Button>
            <Button variant="primary" disabled={busy || !hasApprovalToken || isStale} state={pendingAction === 'approving' ? 'busy' : 'idle'} data-testid="hitl-approve-btn" onClick={() => onDecision('approve')} className="min-h-[44px]">
              승인하고 적용
            </Button>
          </div>
        </section>
      )}

      {pendingAction !== 'starting' && (
        <Button variant={waiting || run?.state === 'VERIFIED' ? 'default' : 'primary'} icon={Play} disabled={busy} onClick={onStart} data-testid="harness-start-btn" className="w-full">
          {run ? '지금 상태로 다시 분석하기' : 'AI 자동 개선 시작'}
        </Button>
      )}

      {(!run || busy) && !waiting && !error && (
        <p className="text-xs text-mute">약한 곳을 찾고 설계 패턴에서 근거를 골라 고칠 방법을 제안합니다. 승인하기 전에는 설계도를 바꾸지 않고, 적용한 뒤 결과가 나빠지면 되돌립니다.</p>
      )}
      <button type="button" onClick={onOpenPatterns} className="min-h-10 self-start text-xs font-semibold text-fg underline underline-offset-4">
        AI가 참고하는 설계 패턴 보기
      </button>

      {run && run.steps.length > 0 && (
        <section aria-labelledby="timeline-heading" className="border-t border-line pt-3">
          <h3 id="timeline-heading" className="text-xs font-semibold text-mute">
            실행 기록
          </h3>
          <ol className="mt-2 grid gap-2" data-testid="harness-timeline">
            {run.steps.map((step, i) => (
              <li key={`${step.state}-${step.attempt}-${i}`} className="text-2xs">
                <p className="flex items-baseline justify-between gap-2">
                  <strong className="font-semibold text-fg">{HARNESS_STATE_LABELS[step.state]}</strong>
                  <time dateTime={step.createdAt} className="shrink-0 text-mute">
                    {formatDateTime(step.createdAt)}
                  </time>
                </p>
                <p className="text-mute">{step.detail}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function DeltaTable({ delta }: { delta: NonNullable<HarnessRun['delta']> }) {
  const { before: b, after: a, delta: d } = delta;
  const rows = [
    { label: '응답 속도(p95)', from: formatMs(b.p95Ms), to: formatMs(a.p95Ms), better: d.p95Ms < 0, worse: d.p95Ms > 0 },
    { label: '가용성', from: formatAvailability(b.availability), to: formatAvailability(a.availability), better: d.availability > 0, worse: d.availability < 0 },
    { label: '단일 장애점', from: `${b.spofCount}개`, to: `${a.spofCount}개`, better: d.spofCount < 0, worse: d.spofCount > 0 },
    { label: '월 비용', from: formatUsd(b.monthlyUsd), to: formatUsd(a.monthlyUsd), better: false, worse: false },
    { label: '최대 사용률', from: formatPercent(b.maxUtilization, 1), to: formatPercent(a.maxUtilization, 1), better: a.maxUtilization < b.maxUtilization, worse: a.maxUtilization > b.maxUtilization },
  ];
  return (
    <div data-testid="hitl-delta">
      <table className="w-full border-collapse text-sm [&_td]:py-1.5 [&_th]:py-1.5 [&_tr]:border-b [&_tr]:border-line">
        <thead className="text-2xs text-mute">
          <tr>
            <th className="text-left font-medium">지표</th>
            <th className="text-right font-medium">지금</th>
            <th className="text-right font-medium">적용하면</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="text-left font-medium text-mute">
                {r.label}
              </th>
              <td className="text-right font-semibold">{r.from}</td>
              <td className={`text-right font-semibold ${r.better ? 'text-ok-fg' : r.worse ? 'text-warn-fg' : ''}`}>{r.to}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {delta.regressions.length > 0 && (
        <div data-testid="hitl-regressions" className="mt-2 rounded-[7px] border border-bad/60 bg-bad/10 p-3 text-xs">
          <p className="font-semibold text-bad-fg">나빠지는 지표 {delta.regressions.length}건</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {delta.regressions.map((r, i) => (
              <li key={`${r.code}-${i}`}>
                [{r.code}] {r.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
