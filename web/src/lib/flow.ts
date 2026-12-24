import type { ArchSpec } from '@shared/dsl';
import type { ExperimentVerdict, NodeMetrics, SimResult } from '@shared/simulator';

/** 카드와 선의 상태를 한 곳에서 정한다. 대문과 스튜디오가 함께 쓴다. */
export type NodeStatus = 'ok' | 'warm' | 'hot' | 'down' | 'off';
export const WARM_AT = 0.7;

export function nodeStatus(m: Pick<NodeMetrics, 'killed' | 'down' | 'utilization'>): NodeStatus {
  if (m.killed) return 'off';
  if (m.down) return 'down';
  if (m.utilization >= 1) return 'hot';
  return m.utilization >= WARM_AT ? 'warm' : 'ok';
}

export type FlowState = 'flow' | 'jam' | 'cut';
export interface EdgeFlow {
  id: string;
  source: string;
  target: string;
  kind: 'sync' | 'async';
  /** flow: 흐름, jam: 받는 쪽 과부하, cut: 끊김 */
  state: FlowState;
  /** 가장 오래 걸리는 경로 위의 선 */
  critical: boolean;
  /** 받는 부품에 들어오는 초당 요청. 선의 속도가 된다. */
  tps: number;
  /** 빛줄기를 움직일지. 부품이 많으면 일부 선에만 켠다. 비동기 점선은 언제나 흐른다. */
  beam: boolean;
}

/** 이보다 부품이 많으면 빛줄기를 가장 오래 걸리는 경로와 고른 부품의 선에만 둔다. */
export const BEAM_NODE_LIMIT = 20;

export function edgeFlows(spec: ArchSpec, result: SimResult, selectedId: string | null = null): EdgeFlow[] {
  const metrics = new Map(result.nodes.map((n) => [n.id, n]));
  const path = new Set(result.criticalPath.slice(1).map((id, i) => `${result.criticalPath[i]}>${id}`));
  const many = spec.nodes.length > BEAM_NODE_LIMIT;
  return spec.edges.map((e) => {
    const from = metrics.get(e.source);
    const to = metrics.get(e.target);
    const cut = Boolean(from?.down || from?.killed || to?.down || to?.killed);
    const sync = e.mode === 'sync';
    const critical = sync && !cut && result.syncAlive && path.has(`${e.source}>${e.target}`);
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      kind: e.mode,
      state: cut ? 'cut' : sync && (to?.utilization ?? 0) >= 1 ? 'jam' : 'flow',
      critical,
      tps: to?.inflowTps ?? 0,
      beam: !many || critical || e.source === selectedId || e.target === selectedId,
    };
  });
}

/** 한 바퀴 도는 시간(초). 요청이 많을수록 짧고, 긴 선은 그만큼 오래 걸린다. */
export function flowSeconds(flow: Pick<EdgeFlow, 'kind' | 'state' | 'tps'>, length: number): number {
  const load = Math.log10(Math.max(10, flow.tps));
  const s = flow.kind === 'async' ? Math.max(0.5, 2.2 - load * 0.45) : (flow.state === 'jam' ? 1.5 : 1) * Math.max(1.5, ((1.5 + length / 260) * (4.2 - load)) / 1.5);
  return Math.round(s * 100) / 100;
}

/** 선마다 출발 시점을 어긋나게 한다. 같은 id면 항상 같다. */
export const flowPhase = (id: string) => -((id.length % 7) * 0.31);

/** 시작 부품에서 몇 칸 떨어졌는지. 상태가 번지는 순서로 쓴다. */
export function hopsFrom(spec: Pick<ArchSpec, 'edges'>, origins: readonly string[]): Record<string, number> {
  const hops: Record<string, number> = Object.fromEntries(origins.map((id) => [id, 0]));
  const queue = [...origins];
  for (const id of queue) {
    for (const e of spec.edges) {
      const next = e.source === id ? e.target : e.target === id ? e.source : null;
      if (next === null || next in hops) continue;
      hops[next] = hops[id]! + 1;
      queue.push(next);
    }
  }
  return hops;
}
export const WAVE_MS = 80;

/** 고른 부품과 직접 이어진 부품. 나머지는 흐리게 한다. */
export function neighborsOf(spec: Pick<ArchSpec, 'edges'>, id: string): Set<string> {
  return new Set([id, ...spec.edges.filter((e) => e.source === id || e.target === id).flatMap((e) => [e.source, e.target])]);
}

export type Tone = 'good' | 'warn' | 'bad';
export const VERDICT_TONE: Record<ExperimentVerdict, Tone> = { holds: 'good', slow: 'warn', backlog: 'warn', overload: 'bad', down: 'bad' };
