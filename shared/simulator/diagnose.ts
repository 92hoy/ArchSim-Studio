import type { Diagnosis } from '../api/contracts';
import type { ArchSpec, Workload } from '../dsl/schema';
import { type SimOptions, type SimResult, simulate } from './simulate';

export const HIGH_LATENCY_P95_MS = 500;

/** 결정론적 진단. Harness·Eval·UI가 공유한다. 같은 입력의 `simulate` 결과가 있으면 `r`로 넘겨 재계산을 피한다. */
export function diagnose(spec: ArchSpec, workload: Workload, options: SimOptions = {}, r: SimResult = simulate(spec, workload, options)): Diagnosis[] {
  const out: Diagnosis[] = [];
  const add = (code: Diagnosis['code'], nodeIds: string[], message: string) => out.push({ code, nodeIds, message });

  if (!r.syncAlive) add('SYNC_OUTAGE', r.nodes.filter((n) => n.killed).map((n) => n.id), '동기 요청 경로가 끊겼습니다');
  const saturated = r.nodes.filter((n) => n.utilization >= 1).map((n) => n.id);
  if (saturated.length) add('SATURATION', saturated, `용량 초과: ${saturated.join(', ')}`);
  if (r.spofIds.length) add('SPOF', r.spofIds, `단일 장애점: ${r.spofIds.join(', ')}`);

  const killed = options.killed ?? [];
  const caches = spec.nodes.filter((n) => n.type === 'cache');
  const alreadyDown = caches.some((c) => killed.includes(c.id));
  // 캐시가 살아 있으면 "전체 캐시가 죽었을 때"를, 이미 죽었으면 현재 상태를 본다.
  const stampede = caches.length ? (alreadyDown ? r : simulate(spec, workload, { killed: [...killed, ...caches.map((c) => c.id)] })) : null;
  const flooded = stampede?.nodes.filter((n) => n.type === 'db' && n.utilization >= 1 && (alreadyDown || !saturated.includes(n.id))).map((n) => n.id) ?? [];
  if (flooded.length) add('STAMPEDE_RISK', flooded, `캐시 장애 시 DB 포화: ${flooded.join(', ')}`);

  if (r.backlogTps > 0) add('QUEUE_BACKLOG', spec.nodes.filter((n) => n.type === 'mq').map((n) => n.id), `큐 적체 ${r.backlogTps.toFixed(0)} msg/s`);
  if (r.syncAlive && !saturated.length && r.p95Ms >= HIGH_LATENCY_P95_MS) add('HIGH_LATENCY', r.criticalPath, `p95 ${r.p95Ms.toFixed(0)}ms`);
  if (!out.length) add('HEALTHY', [], '문제가 발견되지 않았습니다');
  return out;
}
