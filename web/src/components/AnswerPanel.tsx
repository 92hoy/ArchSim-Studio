import type { ReactNode } from 'react';
import type { ExperimentAnswer } from '@shared/simulator';
import { Crosshair, RotateCcw, Sparkles } from 'lucide-react';
import { VERDICT_TONE } from '../lib/flow';
import { Button } from './ui';

interface AnswerPanelProps {
  answer: ExperimentAnswer;
  /** 질문이 켜져 있는지 */
  active: boolean;
  /** 부품, 트래픽, 구조 중 무엇이든 처음과 달라졌는지 */
  touched: boolean;
  aiBusy: boolean;
  onRestore: () => void;
  onFocusNode: (id: string) => void;
  onImprove: () => void;
  children: ReactNode;
}

/** 답 문장과 지표. 아무것도 바꾸지 않았고 버티는 중이면 `지금은 버팁니다`로 쉰다. */
export function AnswerPanel({ answer, active, touched, aiBusy, onRestore, onFocusNode, onImprove, children }: AnswerPanelProps) {
  const resting = !active && !touched && answer.verdict === 'holds';
  const tone = resting ? undefined : VERDICT_TONE[answer.verdict];
  const focusId = answer.focusNodeId;
  return (
    <section aria-label="답과 지표" data-tone={tone} className="verdict border-b border-line px-4 pb-4 pt-[18px]">
      <div role="status" data-testid={active ? 'experiment-answer' : 'current-answer'} data-verdict={answer.verdict}>
        <p className={`text-[19px] font-bold leading-snug tracking-tight ${tone ? `fg-${tone}` : 'text-fg'}`}>{resting ? '지금은 버팁니다' : answer.headline}</p>
        <p className="mt-0.5 text-sm text-fg/85">{answer.reason}</p>
      </div>
      <div className="mt-3.5">{children}</div>
      {active && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {focusId && (
            <Button icon={Crosshair} onClick={() => onFocusNode(focusId)} className="answer-action">
              원인 보기
            </Button>
          )}
          {answer.verdict !== 'holds' && (
            <Button icon={Sparkles} disabled={aiBusy} onClick={onImprove} data-testid="experiment-improve" className="answer-action">
              AI로 고치기
            </Button>
          )}
          <Button icon={RotateCcw} onClick={onRestore} data-testid="experiment-restore" className="answer-action">
            원래대로
          </Button>
        </div>
      )}
    </section>
  );
}
