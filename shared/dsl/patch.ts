import { z } from 'zod';
import { type ParseResult, parseArchitecture } from './invariants';
import { ArchEdgeSchema, ArchNodeSchema, type ArchSpec, IdSchema, MqEngineSchema, ReplicasSchema, TierSchema } from './schema';

export const PatchOpSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add_node'), node: ArchNodeSchema }),
  z.strictObject({ op: z.literal('remove_node'), nodeId: IdSchema }),
  z.strictObject({
    op: z.literal('update_node'),
    nodeId: IdSchema,
    changes: z
      .strictObject({ tier: TierSchema.optional(), replicas: ReplicasSchema.optional(), mqEngine: MqEngineSchema.optional() })
      .refine((c) => Object.values(c).some((v) => v !== undefined), '변경 항목이 최소 1개 필요합니다'),
  }),
  z.strictObject({ op: z.literal('add_edge'), edge: ArchEdgeSchema }),
  z.strictObject({ op: z.literal('remove_edge'), edgeId: IdSchema }),
]);

export const ArchPatchSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  rationale: z.string().trim().min(1).max(1000),
  ops: z.array(PatchOpSchema).min(1).max(20),
});
export type PatchOp = z.infer<typeof PatchOpSchema>;
export type ArchPatch = z.infer<typeof ArchPatchSchema>;

const fail = (message: string, ref: string): ParseResult => ({ ok: false, issues: [{ code: 'PATCH_ERROR', message, refs: [ref] }] });

/** 원본을 변경하지 않고 패치를 적용한 뒤 스키마와 불변식을 재검증한다. */
export function applyPatch(spec: ArchSpec, patch: ArchPatch): ParseResult {
  const next = structuredClone(spec);
  for (const op of patch.ops) {
    switch (op.op) {
      case 'add_node':
        next.nodes.push(structuredClone(op.node));
        break;
      case 'add_edge':
        next.edges.push({ ...op.edge });
        break;
      case 'remove_node':
        if (!next.nodes.some((n) => n.id === op.nodeId)) return fail(`노드 없음: ${op.nodeId}`, op.nodeId);
        next.nodes = next.nodes.filter((n) => n.id !== op.nodeId);
        next.edges = next.edges.filter((e) => e.source !== op.nodeId && e.target !== op.nodeId);
        break;
      case 'remove_edge':
        if (!next.edges.some((e) => e.id === op.edgeId)) return fail(`엣지 없음: ${op.edgeId}`, op.edgeId);
        next.edges = next.edges.filter((e) => e.id !== op.edgeId);
        break;
      case 'update_node': {
        const node = next.nodes.find((n) => n.id === op.nodeId);
        if (!node) return fail(`노드 없음: ${op.nodeId}`, op.nodeId);
        const { tier, replicas, mqEngine } = op.changes;
        if (tier !== undefined) node.tier = tier;
        if (replicas !== undefined) node.replicas = replicas;
        if (mqEngine !== undefined) {
          if (node.type !== 'mq') return fail(`mqEngine은 mq 노드에만 적용됩니다: ${op.nodeId}`, op.nodeId);
          node.meta.engine = mqEngine;
        }
      }
    }
  }
  return parseArchitecture(next);
}
