import type { Experiment } from '@shared/simulator';
import type { ExperimentPreview } from '../lib/preview';

interface QuestionListProps {
  previews: ExperimentPreview[];
  activeId: Experiment['id'] | null;
  /** 좁은 화면에서는 옆으로 미는 한 줄로 놓는다 */
  row: boolean;
  onRun: (e: Experiment) => void;
  onRestore: () => void;
}

/** 만약에 질문. 누르기 전에도 결과가 보이고, 다시 누르면 원래대로 돌아간다. */
export function QuestionList({ previews, activeId, row, onRun, onRestore }: QuestionListProps) {
  return (
    <section aria-label="만약에 실험" className={`border-b border-line bg-panel ${row ? 'py-2.5' : 'px-4 pb-3 pt-4'}`}>
      <h2 className={row ? 'sr-only' : 'mb-2 text-xs font-semibold text-mute'}>만약에</h2>
      <div data-testid="experiment-list" className={row ? 'question-row no-scrollbar flex gap-2 overflow-x-auto px-4' : '-mx-2 flex flex-col'}>
        {previews.map(({ experiment, short, tone }) => {
          const on = activeId === experiment.id;
          return (
            <button key={experiment.id} type="button" data-testid={`experiment-${experiment.id}`} aria-pressed={on} onClick={() => (on ? onRestore() : onRun(experiment))} className="question">
              <span className="min-w-0 flex-1">{experiment.question}</span>
              <span className="badge" data-tone={tone} data-testid={`preview-${experiment.id}`}>
                {short}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
