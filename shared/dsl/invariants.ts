import { z } from 'zod';
import { type ArchSpec, ArchSpecSchema, type NodeType } from './schema';

export const INVARIANT_CODES = [
  'DUP_ID',
  'DANGLING_EDGE',
  'NO_CLIENT_ENTRY',
  'ISOLATED_NODE',
  'SYNC_CYCLE',
  'FORBIDDEN_DIRECT_LINK',
  'MQ_MODE_MISMATCH',
] as const;
export const IssueCodeSchema = z.enum([...INVARIANT_CODES, 'SCHEMA_ERROR', 'PATCH_ERROR']);
export const ValidationIssueSchema = z.object({ code: IssueCodeSchema, message: z.string(), refs: z.array(z.string()) });
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;
export type ParseResult = { ok: true; spec: ArchSpec } | { ok: false; issues: ValidationIssue[] };

/** 허용 링크 표. 여기에 없으면 FORBIDDEN_DIRECT_LINK. */
export const ALLOWED_LINKS: Record<NodeType, readonly NodeType[]> = {
  client: ['cdn', 'lb', 'api', 'storage'],
  cdn: ['lb', 'api', 'storage'],
  lb: ['api'],
  api: ['lb', 'api', 'cache', 'mq', 'db', 'storage'],
  cache: ['db'],
  mq: ['worker', 'api'],
  worker: ['lb', 'api', 'cache', 'mq', 'db', 'storage'],
  db: [],
  storage: [],
};

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

function findSyncCycle(spec: ArchSpec): string[] {
  const indegree = new Map(spec.nodes.map((n) => [n.id, 0]));
  const edges = spec.edges.filter((e) => e.mode === 'sync' && indegree.has(e.source) && indegree.has(e.target));
  for (const e of edges) indegree.set(e.target, indegree.get(e.target)! + 1);
  const queue = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  for (const id of queue) {
    indegree.delete(id);
    for (const e of edges) {
      if (e.source !== id) continue;
      const d = indegree.get(e.target)! - 1;
      indegree.set(e.target, d);
      if (d === 0) queue.push(e.target);
    }
  }
  return [...indegree.keys()];
}

export function checkInvariants(spec: ArchSpec): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (code: ValidationIssue['code'], message: string, refs: string[]) => issues.push({ code, message, refs });
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));

  for (const id of duplicates(spec.nodes.map((n) => n.id))) add('DUP_ID', `중복 노드 ID: ${id}`, [id]);
  for (const id of duplicates(spec.edges.map((e) => e.id))) add('DUP_ID', `중복 엣지 ID: ${id}`, [id]);

  for (const e of spec.edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || !t) {
      add('DANGLING_EDGE', `엣지 ${e.id}가 존재하지 않는 노드를 가리킵니다`, [e.id]);
      continue;
    }
    if (!ALLOWED_LINKS[s.type].includes(t.type)) {
      add('FORBIDDEN_DIRECT_LINK', `${s.type} → ${t.type} 직접 연결은 금지됩니다 (${e.id})`, [e.id, s.id, t.id]);
    }
    const touchesMq = s.type === 'mq' || t.type === 'mq';
    if (touchesMq !== (e.mode === 'async')) {
      add('MQ_MODE_MISMATCH', touchesMq ? `mq 엣지 ${e.id}는 async여야 합니다` : `async 엣지 ${e.id}는 mq를 거쳐야 합니다`, [e.id]);
    }
  }

  const reachable = new Set(
    spec.nodes.filter((n) => n.type === 'client' && spec.edges.some((e) => e.source === n.id)).map((n) => n.id),
  );
  if (reachable.size === 0) {
    add('NO_CLIENT_ENTRY', '트래픽을 보내는 client 노드가 없습니다', []);
    // 진입점이 없으면 도달성 대신 연결 여부만 본다.
    for (const e of spec.edges) reachable.add(e.source).add(e.target);
  } else {
    for (const id of reachable) for (const e of spec.edges) if (e.source === id) reachable.add(e.target);
  }
  for (const n of spec.nodes) {
    if (!reachable.has(n.id)) add('ISOLATED_NODE', `노드 ${n.id}는 client에서 도달할 수 없습니다`, [n.id]);
  }

  const cycle = findSyncCycle(spec);
  if (cycle.length) add('SYNC_CYCLE', `동기 호출 순환: ${cycle.join(', ')}`, cycle);
  return issues;
}

export function parseArchitecture(input: unknown): ParseResult {
  const parsed = ArchSpecSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        code: 'SCHEMA_ERROR' as const,
        message: `${i.path.join('.') || '(root)'}: ${i.message}`,
        refs: [i.path.join('.')],
      })),
    };
  }
  const issues = checkInvariants(parsed.data);
  return issues.length ? { ok: false, issues } : { ok: true, spec: parsed.data };
}
