import type { ArchSpec } from '@shared/dsl';
import { answerExperiment, type Experiment, type ExperimentAnswer, saturationDau, simulate, type SimResult } from '@shared/simulator';
import { type Tone, VERDICT_TONE } from './flow';

export const formatPeople = (n: number) => (n >= 1e8 ? `${(n / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억 명` : n >= 1e4 ? `${Math.floor(n / 1e4).toLocaleString('ko-KR')}만 명` : `${Math.floor(n).toLocaleString('ko-KR')}명`);

export interface ExperimentPreview {
  experiment: Experiment;
  result: SimResult;
  answer: ExperimentAnswer;
  tone: Tone;
  /** 질문을 누르기 전에 보이는 짧은 결과: `77%`, `463%`, `멈춤`, `밀림`, `108만 명` */
  short: string;
}

/** 질문을 눌렀을 때와 같은 계산으로 결과를 미리 구한다. 대문과 스튜디오가 함께 쓴다. */
export function previewExperiment(spec: ArchSpec, experiment: Experiment): ExperimentPreview {
  const result = simulate(spec, experiment.workload, { killed: experiment.killed });
  const answer = answerExperiment(spec, result);
  const limit = experiment.id === 'find-limit' ? saturationDau(experiment.workload, result) : null;
  const short =
    limit !== null ? formatPeople(limit) : answer.verdict === 'down' ? '멈춤' : answer.verdict === 'backlog' ? '밀림' : `${Math.round(result.maxUtilization * 100).toLocaleString('ko-KR')}%`;
  return { experiment, result, answer, tone: VERDICT_TONE[answer.verdict], short };
}
