import type { ArchSpec } from '@shared/dsl';
import { answerExperiment, type Experiment, type ExperimentVerdict, type SimResult } from '@shared/simulator';
import { Crosshair, RotateCcw, Sparkles } from 'lucide-react';
import { formatAvailability, formatMs, formatUsd } from '../lib/format';

interface ExperimentBarProps {
  spec: ArchSpec;
  experiments: Experiment[];
  active: Experiment | null;
  before: SimResult | null;
  result: SimResult;
  aiBusy: boolean;
  onRun: (e: Experiment) => void;
  onRestore: () => void;
  onFocusNode: (id: string) => void;
  onImprove: () => void;
}

const VERDICT_TONE: Record<ExperimentVerdict, string> = {
  holds: 'text-emerald-300',
  slow: 'text-chalk',
  backlog: 'text-chalk',
  overload: 'text-pencil',
  down: 'text-pencil',
};

export function ExperimentBar({ spec, experiments, active, before, result, aiBusy, onRun, onRestore, onFocusNode, onImprove }: ExperimentBarProps) {
  const answer = active ? answerExperiment(spec, result) : null;
  const focusId = answer?.focusNodeId;
  const changes =
    active && before
      ? [
          { label: '가용성', from: formatAvailability(before.availability), to: formatAvailability(result.availability) },
          { label: '느린 요청(p95)', from: formatMs(before.p95Ms), to: formatMs(result.p95Ms) },
          { label: '월 비용', from: formatUsd(before.cost.total), to: formatUsd(result.cost.total) },
        ].filter((c) => c.from !== c.to)
      : [];

  return (
    <section aria-label="만약에 실험" className="shrink-0 border-b border-slate-800 bg-chrome">
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto px-3 py-2 lg:px-4" data-testid="experiment-list">
        <span className="hidden shrink-0 pr-1 text-xs text-slate-300 md:inline">만약에</span>
        {experiments.map((e) => {
          const on = active?.id === e.id;
          return (
            <button
              key={e.id}
              type="button"
              data-testid={`experiment-${e.id}`}
              aria-pressed={on}
              onClick={() => (on ? onRestore() : onRun(e))}
              className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold ${
                on ? 'border-chalk bg-chalk text-ink' : 'border-slate-600 text-slate-100 hover:border-slate-400 hover:bg-raised'
              }`}
            >
              {e.question}
            </button>
          );
        })}
      </div>

      {active && answer && (
        <div role="status" data-testid="experiment-answer" data-verdict={answer.verdict} className="flex flex-col gap-2.5 border-t border-slate-800 bg-panel px-3 py-3 md:flex-row md:items-center md:justify-between lg:px-4">
          <div className="min-w-0">
            <p className="text-sm leading-snug">
              <strong className={`mr-2 text-lg font-bold ${VERDICT_TONE[answer.verdict]}`}>{answer.headline}</strong>
              <span className="text-slate-100">{answer.reason}</span>
            </p>
            {changes.length > 0 && (
              <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-2xs text-slate-300">
                {changes.map((c) => (
                  <div key={c.label} className="flex gap-1.5">
                    <dt className="text-slate-400">{c.label}</dt>
                    <dd className="tabular-nums">
                      {c.from} → <strong className="text-slate-50">{c.to}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {focusId && (
              <button type="button" onClick={() => onFocusNode(focusId)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-600 px-3 text-xs font-semibold text-slate-100 hover:bg-raised">
                <Crosshair className="h-4 w-4" aria-hidden="true" />
                원인 보기
              </button>
            )}
            {answer.verdict !== 'holds' && (
              <button type="button" disabled={aiBusy} onClick={onImprove} data-testid="experiment-improve" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-chalk px-3 text-xs font-bold text-ink hover:bg-chalk-soft disabled:opacity-60">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                AI로 고치기
              </button>
            )}
            <button type="button" onClick={onRestore} data-testid="experiment-restore" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-600 px-3 text-xs font-semibold text-slate-100 hover:bg-raised">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              원래대로
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
