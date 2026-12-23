import { z } from 'zod';

export const NODE_TYPES = ['client', 'cdn', 'lb', 'api', 'cache', 'mq', 'worker', 'db', 'storage'] as const;
export const TIERS = ['small', 'medium', 'large', 'xlarge', 'managed'] as const;
export const MQ_ENGINES = ['kafka', 'redis_streams', 'rabbitmq'] as const;
export const KRR_PULSE_URL = 'https://krr-pulse.hoy9209.workers.dev/#/ai';

export const NodeTypeSchema = z.enum(NODE_TYPES);
export const TierSchema = z.enum(TIERS);
export const MqEngineSchema = z.enum(MQ_ENGINES);
export const IdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, '소문자·숫자·-·_ 1~48자');
export const ReplicasSchema = z.number().int().min(1).max(20);
const LabelSchema = z.string().trim().min(1).max(60);

export const MqMetaSchema = z.strictObject({
  engine: MqEngineSchema,
  // 상수 주입: LLM이 URL을 만들어낼 수 없다.
  drilldownUrl: z.literal(KRR_PULSE_URL).default(KRR_PULSE_URL),
});

const nodeBase = { id: IdSchema, label: LabelSchema, tier: TierSchema, replicas: ReplicasSchema };
const plain = <T extends string>(type: T) => z.strictObject({ ...nodeBase, type: z.literal(type) });

export const ArchNodeSchema = z.discriminatedUnion('type', [
  plain('client'),
  plain('cdn'),
  plain('lb'),
  plain('api'),
  plain('cache'),
  z.strictObject({ ...nodeBase, type: z.literal('mq'), meta: MqMetaSchema }),
  plain('worker'),
  plain('db'),
  plain('storage'),
]);

export const EdgeModeSchema = z.enum(['sync', 'async']);
export const ArchEdgeSchema = z.strictObject({ id: IdSchema, source: IdSchema, target: IdSchema, mode: EdgeModeSchema });

export const ArchSpecSchema = z.strictObject({
  version: z.literal('1.0'),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  nodes: z.array(ArchNodeSchema).min(1).max(40),
  edges: z.array(ArchEdgeSchema).max(120),
});

/** 사용자 입력(슬라이더). LLM 출력에는 포함되지 않는다. */
export const WorkloadSchema = z.strictObject({
  dau: z.number().int().min(1_000).max(100_000_000),
  peakFactor: z.number().min(1).max(20).default(3),
  cacheHitRate: z.number().min(0).max(0.99).default(0.8),
  payloadKb: z.number().min(0.1).max(10_000).default(20),
});

export type NodeType = z.infer<typeof NodeTypeSchema>;
export type Tier = z.infer<typeof TierSchema>;
export type MqEngine = z.infer<typeof MqEngineSchema>;
export type ArchNode = z.infer<typeof ArchNodeSchema>;
export type ArchEdge = z.infer<typeof ArchEdgeSchema>;
export type ArchSpec = z.infer<typeof ArchSpecSchema>;
export type Workload = z.infer<typeof WorkloadSchema>;
