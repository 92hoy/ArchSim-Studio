import { ALLOWED_LINKS, type ArchEdge, type ArchNode, ArchPatchSchema, type ArchSpec, applyPatch, KRR_PULSE_URL, type NodeType, type ParseResult, type PatchOp } from '@shared/dsl';

/** 화면에서 하는 편집도 AI와 같은 패치 경로(`applyPatch`)로 검증한다. */
export function editSpec(spec: ArchSpec, title: string, ops: PatchOp[]): ParseResult {
  const patch = ArchPatchSchema.safeParse({ title, rationale: '사용자가 직접 편집', ops });
  if (!patch.success) {
    return { ok: false, issues: patch.error.issues.map((i) => ({ code: 'SCHEMA_ERROR' as const, message: i.message, refs: [] })) };
  }
  return applyPatch(spec, patch.data);
}

export const canLink = (from: NodeType, to: NodeType) => ALLOWED_LINKS[from].includes(to);

function uniqueId(base: string, taken: Set<string>): string {
  const head = base.slice(0, 44);
  let id = head;
  for (let i = 2; taken.has(id); i++) id = `${head}-${i}`;
  return id;
}

export function makeEdge(spec: ArchSpec, source: Pick<ArchNode, 'id' | 'type'>, target: Pick<ArchNode, 'id' | 'type'>): ArchEdge {
  return {
    id: uniqueId(`${source.id}-${target.id}`, new Set(spec.edges.map((e) => e.id))),
    source: source.id,
    target: target.id,
    // 큐를 거치는 연결만 비동기다(MQ_MODE_MISMATCH 불변식).
    mode: source.type === 'mq' || target.type === 'mq' ? 'async' : 'sync',
  };
}

export function makeNode(spec: ArchSpec, type: NodeType, label: string): ArchNode {
  const base = { id: uniqueId(type, new Set(spec.nodes.map((n) => n.id))), label, tier: 'medium' as const, replicas: 1 };
  return type === 'mq' ? { ...base, type, meta: { engine: 'kafka', drilldownUrl: KRR_PULSE_URL } } : { ...base, type };
}
