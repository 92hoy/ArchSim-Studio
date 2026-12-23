import { z } from 'zod';
import { type ArchEdge, type ArchNode, type ArchSpec, NodeTypeSchema, type Workload } from '../dsl/schema';
import * as C from './catalog';

export const NodeMetricsSchema = z.object({
  id: z.string(),
  type: NodeTypeSchema,
  inflowTps: z.number(),
  capacityTps: z.number(),
  utilization: z.number(),
  latencyMs: z.number(),
  monthlyUsd: z.number(),
  killed: z.boolean(),
  /** Kill 또는 동기 의존성 단절로 요청을 처리할 수 없음 */
  down: z.boolean(),
  spof: z.boolean(),
});
export const SimResultSchema = z.object({
  peakTps: z.number(),
  nodes: z.array(NodeMetricsSchema),
  syncAlive: z.boolean(),
  availability: z.number(),
  p95Ms: z.number(),
  criticalPath: z.array(z.string()),
  asyncLatencyMs: z.number().nullable(),
  backlogTps: z.number(),
  spofIds: z.array(z.string()),
  bottleneckId: z.string().nullable(),
  maxUtilization: z.number(),
  cost: z.object({ compute: z.number(), storage: z.number(), egress: z.number(), total: z.number() }),
});
export type NodeMetrics = z.infer<typeof NodeMetricsSchema>;
export type SimResult = z.infer<typeof SimResultSchema>;
export interface SimOptions {
  killed?: readonly string[];
}

export const peakTps = (w: Pick<Workload, 'dau' | 'peakFactor'>) => ((w.dau * C.REQUESTS_PER_USER_DAY) / 86_400) * w.peakFactor;
export const scalingEfficiency = (replicas: number) => 1 - 0.03 * Math.min(replicas - 1, 10);
export const nodeCapacity = (n: Pick<ArchNode, 'type' | 'tier' | 'replicas'>) => C.CATALOG[n.type][n.tier].tps * n.replicas * scalingEfficiency(n.replicas);
export const mm1Latency = (baseMs: number, rho: number) => (rho >= 1 ? C.LATENCY_CAP_MS : Math.min(C.LATENCY_CAP_MS, baseMs / (1 - rho)));

/** sync 엣지를 우선 채택하고, 순환을 만드는 async 엣지는 전파에서 제외한다. */
function buildDag(spec: ArchSpec) {
  const out = new Map<string, ArchEdge[]>(spec.nodes.map((n) => [n.id, []]));
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set([from]);
    for (const id of seen) {
      if (id === to) return true;
      for (const e of out.get(id)!) seen.add(e.target);
    }
    return false;
  };
  for (const mode of ['sync', 'async'] as const) {
    for (const e of spec.edges) {
      if (e.mode === mode && (mode === 'sync' || !reaches(e.target, e.source))) out.get(e.source)!.push(e);
    }
  }
  const indegree = new Map(spec.nodes.map((n) => [n.id, 0]));
  for (const edges of out.values()) for (const e of edges) indegree.set(e.target, indegree.get(e.target)! + 1);
  const order = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  for (const id of order) {
    for (const e of out.get(id)!) {
      const d = indegree.get(e.target)! - 1;
      indegree.set(e.target, d);
      if (d === 0) order.push(e.target);
    }
  }
  return { out, order };
}

type Dag = ReturnType<typeof buildDag>;

/** DAG는 Kill과 무관하므로 SPOF 탐색에서 재사용한다(Workers CPU 절약). */
function runCore(spec: ArchSpec, workload: Workload, killed: ReadonlySet<string>, { out, order }: Dag) {
  const node = new Map(spec.nodes.map((n) => [n.id, n]));
  const syncOut = (id: string) => out.get(id)!.filter((e) => e.mode === 'sync');

  // 1) 구조적 생존: 역위상 순서. 캐시는 죽어도 바이패스되고 async는 영향을 주지 않는다.
  const alive = new Map<string, boolean>();
  for (const id of [...order].reverse()) {
    const n = node.get(id)!;
    const deps = syncOut(id).map((e) => alive.get(e.target)!);
    const isRouter = n.type === 'client' || n.type === 'cdn' || n.type === 'lb';
    const depsOk = deps.length === 0 || (isRouter ? deps.some(Boolean) : deps.every(Boolean));
    alive.set(id, depsOk && (n.type === 'cache' || !killed.has(id)));
  }

  // 2) 트래픽 전파
  const inflow = new Map(spec.nodes.map((n) => [n.id, 0]));
  const clients = spec.nodes.filter((n) => n.type === 'client');
  const peak = peakTps(workload);
  for (const c of clients) inflow.set(c.id, peak / clients.length);
  for (const id of order) {
    const n = node.get(id)!;
    const dead = killed.has(id);
    if (dead && n.type !== 'cache') continue;
    const tps = inflow.get(id)!;
    const edges = out.get(id)!;
    const send = (e: ArchEdge, amount: number) => inflow.set(e.target, inflow.get(e.target)! + amount);
    if (n.type === 'client' || n.type === 'cdn' || n.type === 'lb' || n.type === 'mq') {
      const forward = n.type === 'cdn' ? tps * (1 - C.CDN_HIT_RATE) : tps;
      const isUp = (e: ArchEdge) => (n.type === 'mq' ? !killed.has(e.target) : alive.get(e.target)!);
      const live = edges.filter(isUp);
      for (const e of live) send(e, forward / live.length);
    } else if (n.type === 'cache') {
      for (const e of edges) send(e, dead ? tps : tps * (1 - workload.cacheHitRate));
    } else {
      const cacheUp = edges.some((e) => node.get(e.target)!.type === 'cache' && !killed.has(e.target));
      for (const e of edges) send(e, cacheUp && node.get(e.target)!.type === 'db' ? tps * (1 - workload.cacheHitRate) : tps);
    }
  }

  // 3) 노드 지표
  const util = new Map<string, number>();
  const latency = new Map<string, number>();
  for (const n of spec.nodes) {
    const rho = inflow.get(n.id)! / nodeCapacity(n);
    const bypassed = n.type === 'cache' && killed.has(n.id);
    util.set(n.id, killed.has(n.id) ? 0 : rho);
    latency.set(n.id, n.type === 'client' || bypassed ? 0 : killed.has(n.id) ? C.LATENCY_CAP_MS : mm1Latency(C.BASE_LATENCY_MS[n.type], rho));
  }

  // 4) 동기 가용성·최장 경로
  const avail = new Map<string, number>();
  const path = new Map<string, { ms: number; ids: string[] }>();
  for (const id of [...order].reverse()) {
    const n = node.get(id)!;
    const edges = syncOut(id);
    const targets = edges.map((e) => avail.get(e.target)!);
    const mean = targets.reduce((a, b) => a + b, 0) / (targets.length || 1);
    const deps =
      targets.length === 0 ? 1 : n.type === 'client' || n.type === 'cdn' ? mean : n.type === 'lb' ? Math.max(...targets) : targets.reduce((a, b) => a * b, 1);
    const replica = n.tier === 'managed' ? C.MANAGED_AVAILABILITY : C.REPLICA_AVAILABILITY;
    // 캐시 장애는 바이패스되므로 자체 가용성을 요구하지 않는다.
    const own = n.type === 'client' || n.type === 'cache' ? 1 : killed.has(id) ? 0 : (1 - (1 - replica) ** n.replicas) / Math.max(1, util.get(id)!);
    avail.set(id, own * deps);
    let best = { ms: 0, ids: [] as string[] };
    for (const e of edges) {
      const p = path.get(e.target)!;
      if (alive.get(e.target) && p.ms >= best.ms) best = p;
    }
    path.set(id, { ms: latency.get(id)! + best.ms, ids: [id, ...best.ids] });
  }

  const entries = clients.map((c) => c.id);
  const syncAlive = entries.length > 0 && entries.every((id) => alive.get(id));
  const availability = entries.reduce((a, id) => a + avail.get(id)!, 0) / (entries.length || 1);
  const critical = entries.map((id) => path.get(id)!).reduce((a, b) => (b.ms > a.ms ? b : a), { ms: 0, ids: [] as string[] });

  // 5) 비동기 큐
  let backlogTps = 0;
  let asyncLatencyMs: number | null = null;
  for (const n of spec.nodes) {
    if (n.type !== 'mq') continue;
    const consumers = out.get(n.id)!.map((e) => node.get(e.target)!);
    const live = consumers.filter((c) => !killed.has(c.id));
    const drained = killed.has(n.id) ? 0 : live.reduce((a, c) => a + Math.min(nodeCapacity(c), inflow.get(n.id)! / live.length), 0);
    backlogTps += Math.max(0, inflow.get(n.id)! - drained);
    const slowest = live.length ? Math.max(...live.map((c) => latency.get(c.id)!)) : C.LATENCY_CAP_MS;
    asyncLatencyMs = Math.max(asyncLatencyMs ?? 0, Math.min(C.LATENCY_CAP_MS, latency.get(n.id)! + slowest));
  }

  return { inflow, util, latency, alive, syncAlive, availability, p95Ms: syncAlive ? Math.min(C.LATENCY_CAP_MS, critical.ms * C.P95_FACTOR) : C.LATENCY_CAP_MS, criticalPath: critical.ids, backlogTps, asyncLatencyMs, out };
}

type Core = ReturnType<typeof runCore>;

function findSpofs(spec: ArchSpec, workload: Workload, killed: ReadonlySet<string>, base: Core, dag: Dag): string[] {
  return spec.nodes
    .filter((n) => n.type !== 'client' && n.replicas === 1 && n.tier !== 'managed' && !killed.has(n.id))
    .filter((n) => {
      const after = runCore(spec, workload, new Set([...killed, n.id]), dag);
      if (base.syncAlive && !after.syncAlive) return true;
      // 라우터가 일부 경로를 잃는 경우와 캐시 스탬피드로 새 포화가 생기는 경우
      if (after.availability < base.availability - 0.05) return true;
      return spec.nodes.some((m) => base.util.get(m.id)! < 1 && after.util.get(m.id)! >= 1 && m.type !== 'worker');
    })
    .map((n) => n.id);
}

function monthlyCost(spec: ArchSpec, workload: Workload) {
  const compute = spec.nodes.reduce((a, n) => a + C.CATALOG[n.type][n.tier].usdMonth * n.replicas, 0);
  const gb = workload.dau * C.STORAGE_GB_PER_USER;
  const storage = spec.nodes.reduce((a, n) => a + gb * (C.STORAGE_USD_PER_GB[n.type] ?? 0) * (n.type === 'db' ? n.replicas : 1), 0);
  const egressGb = (workload.dau * C.REQUESTS_PER_USER_DAY * 30 * workload.payloadKb) / 1024 / 1024;
  const cdnShare = spec.nodes.some((n) => n.type === 'cdn') ? C.CDN_HIT_RATE : 0;
  const egress = egressGb * (cdnShare * C.CDN_EGRESS_USD_PER_GB + (1 - cdnShare) * C.EGRESS_USD_PER_GB);
  return { compute, storage, egress, total: compute + storage + egress };
}

/** 검증을 통과한 spec만 받는다(`parseArchitecture` 선행). */
export function simulate(spec: ArchSpec, workload: Workload, options: SimOptions = {}): SimResult {
  const clientIds = new Set(spec.nodes.filter((n) => n.type === 'client').map((n) => n.id));
  const killed = new Set((options.killed ?? []).filter((id) => !clientIds.has(id)));
  const dag = buildDag(spec);
  const core = runCore(spec, workload, killed, dag);
  const spofIds = findSpofs(spec, workload, killed, core, dag);
  const nodes = spec.nodes.map(
    (n): NodeMetrics => ({
      id: n.id,
      type: n.type,
      inflowTps: core.inflow.get(n.id)!,
      capacityTps: nodeCapacity(n),
      utilization: core.util.get(n.id)!,
      latencyMs: core.latency.get(n.id)!,
      monthlyUsd: C.CATALOG[n.type][n.tier].usdMonth * n.replicas,
      killed: killed.has(n.id),
      down: killed.has(n.id) || !core.alive.get(n.id),
      spof: spofIds.includes(n.id),
    }),
  );
  const busiest = nodes.filter((n) => n.type !== 'client').reduce<NodeMetrics | null>((a, b) => (!a || b.utilization > a.utilization ? b : a), null);
  return {
    peakTps: peakTps(workload),
    nodes,
    syncAlive: core.syncAlive,
    availability: core.availability,
    p95Ms: core.p95Ms,
    criticalPath: core.criticalPath,
    asyncLatencyMs: core.asyncLatencyMs,
    backlogTps: core.backlogTps,
    spofIds,
    bottleneckId: busiest?.id ?? null,
    maxUtilization: busiest?.utilization ?? 0,
    cost: monthlyCost(spec, workload),
  };
}
