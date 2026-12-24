import type { ArchSpec, Workload } from '../dsl/schema';
import { HIGH_LATENCY_P95_MS } from './diagnose';
import { type SimResult, simulate } from './simulate';

/** 사용자가 던지는 "만약에" 질문. 조건만 정의하고 답은 언제나 `simulate`가 계산한다. */
export interface Experiment {
  id: 'cache-down' | 'db-down' | 'traffic-10x' | 'worker-down' | 'find-limit';
  question: string;
  workload: Workload;
  killed: string[];
}
export type ExperimentVerdict = 'holds' | 'slow' | 'backlog' | 'overload' | 'down';
export interface ExperimentAnswer {
  verdict: ExperimentVerdict;
  headline: string;
  reason: string;
  /** 답의 원인이 된 노드. 화면에서 바로 이동할 때 쓴다. */
  focusNodeId: string | null;
}

const MAX_DAU = 100_000_000;

/** 받침 유무에 맞는 조사. 영문 약어는 마지막 글자의 한국어 발음을 따른다. */
export function withJosa(word: string, final: string, noFinal: string): string {
  const last = word.trim().replace(/[)\]]+$/, '').at(-1) ?? '';
  const code = last.charCodeAt(0) - 0xac00;
  const hasFinal = code >= 0 && code <= 11_171 ? code % 28 !== 0 : /[lmnr013678]/i.test(last);
  return word + (hasFinal ? final : noFinal);
}

/**
 * 첫 노드가 포화되는 DAU. 트래픽 전파가 DAU에 선형이므로 현재 최대 사용률에서 바로 구한다.
 * 경로가 끊겼거나 부하가 없으면 null.
 */
export function saturationDau(workload: Workload, result: SimResult): number | null {
  if (!result.syncAlive || result.maxUtilization <= 0) return null;
  return workload.dau / result.maxUtilization;
}

export function buildExperiments(spec: ArchSpec, workload: Workload): Experiment[] {
  const ids = (type: string) => spec.nodes.filter((n) => n.type === type).map((n) => n.id);
  const base = simulate(spec, workload);
  const caches = ids('cache');
  const dbs = ids('db');
  const workers = ids('worker');
  const out: Experiment[] = [];
  if (caches.length) out.push({ id: 'cache-down', question: dbs.length ? '캐시가 죽으면 DB가 버틸까?' : '캐시가 죽으면 버틸까?', workload, killed: caches });
  if (workload.dau < MAX_DAU) {
    const dau = Math.min(MAX_DAU, workload.dau * 10);
    out.push({ id: 'traffic-10x', question: dau === workload.dau * 10 ? '사용자가 10배로 늘면?' : '사용자가 1억 명이 되면?', workload: { ...workload, dau }, killed: [] });
  }
  const db = dbs.find((id) => base.spofIds.includes(id)) ?? dbs[0];
  if (db) out.push({ id: 'db-down', question: 'DB가 꺼지면?', workload, killed: [db] });
  if (workers.length && ids('mq').length) out.push({ id: 'worker-down', question: '워커가 멈추면 작업이 밀릴까?', workload, killed: workers });
  const limit = saturationDau(workload, base);
  if (limit !== null && limit < MAX_DAU) {
    out.push({ id: 'find-limit', question: '몇 명까지 버틸까?', workload: { ...workload, dau: Math.min(MAX_DAU, Math.max(1_000, Math.ceil(limit * 1.01))) }, killed: [] });
  }
  return out;
}

const pct = (ratio: number) => `${Math.round(ratio * 100).toLocaleString('ko-KR')}%`;

/** 시뮬레이션 결과를 사람이 읽는 답으로 바꾼다. 수치는 모두 `result`에서 온다. */
export function answerExperiment(spec: ArchSpec, result: SimResult): ExperimentAnswer {
  const label = (id: string) => spec.nodes.find((n) => n.id === id)?.label ?? id;
  if (!result.syncAlive) {
    const culprit = result.nodes.find((n) => n.killed && n.type !== 'cache') ?? result.nodes.find((n) => n.down);
    const node = spec.nodes.find((n) => n.id === culprit?.id);
    return {
      verdict: 'down',
      headline: '서비스가 멈춥니다',
      reason: node ? `${withJosa(node.label, '이', '가')} 꺼지면 요청을 끝까지 처리할 길이 없습니다. 대신할 경로가 없습니다.` : '요청을 끝까지 처리할 길이 없습니다.',
      focusNodeId: culprit?.id ?? null,
    };
  }
  const busiest = result.nodes.find((n) => n.id === result.bottleneckId);
  if (busiest && busiest.utilization >= 1) {
    return {
      verdict: 'overload',
      headline: '못 버팁니다',
      reason: `${label(busiest.id)}에 처리 용량의 ${pct(busiest.utilization)}가 몰려 가장 먼저 터집니다.`,
      focusNodeId: busiest.id,
    };
  }
  if (result.backlogTps > 0) {
    return {
      verdict: 'backlog',
      headline: '응답은 되지만 뒤에서 밀립니다',
      reason: `큐에 초당 ${Math.round(result.backlogTps).toLocaleString('ko-KR')}건씩 쌓입니다. 사용자 요청은 계속 처리됩니다.`,
      focusNodeId: spec.nodes.find((n) => n.type === 'mq')?.id ?? null,
    };
  }
  if (result.p95Ms >= HIGH_LATENCY_P95_MS) {
    return { verdict: 'slow', headline: '버티지만 느려집니다', reason: `느린 5%의 요청이 ${Math.round(result.p95Ms).toLocaleString('ko-KR')}ms 넘게 걸립니다.`, focusNodeId: result.bottleneckId };
  }
  return {
    verdict: 'holds',
    headline: '버팁니다',
    reason: busiest ? `가장 바쁜 ${label(busiest.id)}도 처리 용량의 ${pct(busiest.utilization)}만 씁니다.` : '부하가 걸리는 곳이 없습니다.',
    focusNodeId: busiest?.id ?? null,
  };
}
