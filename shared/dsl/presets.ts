import type { ArchEdge, ArchNode, ArchSpec, MqEngine, NodeType, Tier, Workload } from './schema';
import { KRR_PULSE_URL } from './schema';

export const PRESET_IDS = ['commerce-500k', 'realtime-chat', 'url-shortener'] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export interface Preset {
  id: PresetId;
  spec: ArchSpec;
  workload: Workload;
}

const node = (id: string, type: Exclude<NodeType, 'mq'>, label: string, tier: Tier, replicas = 1): ArchNode => ({ id, type, label, tier, replicas });
const mq = (id: string, label: string, engine: MqEngine, tier: Tier, replicas: number): ArchNode => ({
  id,
  type: 'mq',
  label,
  tier,
  replicas,
  meta: { engine, drilldownUrl: KRR_PULSE_URL },
});
/** "a>b"는 sync, "a~b"는 async. */
const link = (...pairs: string[]): ArchEdge[] =>
  pairs.map((p) => {
    const mode = p.includes('~') ? 'async' : 'sync';
    const [source, target] = p.split(/[>~]/) as [string, string];
    return { id: `${source}-${target}`, source, target, mode };
  });

export const PRESETS: Record<PresetId, Preset> = {
  'commerce-500k': {
    id: 'commerce-500k',
    workload: { dau: 500_000, peakFactor: 5, cacheHitRate: 0.8, payloadKb: 40 },
    spec: {
      version: '1.0',
      name: 'Commerce 500K DAU',
      description: '상품 조회는 캐시로 흡수하고 주문은 Kafka로 비동기 처리하는 커머스',
      nodes: [
        node('client', 'client', '웹/앱 고객', 'managed'),
        node('cdn', 'cdn', 'CDN', 'managed'),
        node('lb', 'lb', 'L7 로드밸런서', 'managed', 2),
        node('order-api', 'api', '주문 API', 'medium', 3),
        node('product-cache', 'cache', '상품 캐시', 'medium', 2),
        node('order-db', 'db', '주문 DB', 'medium', 1),
        mq('order-mq', '주문 이벤트', 'kafka', 'medium', 3),
        node('order-worker', 'worker', '주문 처리 워커', 'medium', 3),
      ],
      edges: link('client>cdn', 'cdn>lb', 'lb>order-api', 'order-api>product-cache', 'order-api>order-db', 'order-api~order-mq', 'order-mq~order-worker', 'order-worker>order-db'),
    },
  },
  'realtime-chat': {
    id: 'realtime-chat',
    workload: { dau: 200_000, peakFactor: 6, cacheHitRate: 0.7, payloadKb: 4 },
    spec: {
      version: '1.0',
      name: 'Realtime Chat',
      description: 'Redis Streams로 메시지를 팬아웃하는 실시간 채팅',
      nodes: [
        node('client', 'client', '채팅 클라이언트', 'managed'),
        node('lb', 'lb', 'WebSocket LB', 'managed', 2),
        node('chat-api', 'api', '채팅 게이트웨이', 'large', 3),
        node('presence-cache', 'cache', '접속 상태 캐시', 'medium', 2),
        mq('message-mq', '메시지 스트림', 'redis_streams', 'medium', 2),
        node('fanout-worker', 'worker', '팬아웃 워커', 'medium', 2),
        node('message-db', 'db', '메시지 DB', 'large', 2),
        node('media', 'storage', '미디어 저장소', 'managed'),
      ],
      edges: link('client>lb', 'lb>chat-api', 'chat-api>presence-cache', 'chat-api>message-db', 'chat-api>media', 'chat-api~message-mq', 'message-mq~fanout-worker', 'fanout-worker>message-db'),
    },
  },
  'url-shortener': {
    id: 'url-shortener',
    workload: { dau: 100_000, peakFactor: 3, cacheHitRate: 0.9, payloadKb: 1 },
    spec: {
      version: '1.0',
      name: 'URL Shortener',
      description: '읽기 위주의 단축 URL 서비스',
      nodes: [
        node('client', 'client', '사용자', 'managed'),
        node('lb', 'lb', '로드밸런서', 'managed', 2),
        node('redirect-api', 'api', '리다이렉트 API', 'small', 2),
        node('url-cache', 'cache', 'URL 캐시', 'small', 2),
        node('url-db', 'db', 'URL DB', 'small', 2),
      ],
      edges: link('client>lb', 'lb>redirect-api', 'redirect-api>url-cache', 'url-cache>url-db'),
    },
  },
};
