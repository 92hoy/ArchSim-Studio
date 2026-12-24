import type { Diagnosis, HarnessState } from '@shared/api/contracts';
import type { MqEngine, NodeType, Tier } from '@shared/dsl';

export const DAU_MIN = 1_000;
export const DAU_MAX = 100_000_000;
export const DAU_LOG_MIN = Math.log10(DAU_MIN); // 3
export const DAU_LOG_MAX = Math.log10(DAU_MAX); // 8

export function dauToSlider(dau: number): number {
  const clamped = Math.min(DAU_MAX, Math.max(DAU_MIN, dau));
  return Math.log10(clamped);
}

export function sliderToDau(exp: number): number {
  const raw = 10 ** Math.min(DAU_LOG_MAX, Math.max(DAU_LOG_MIN, exp));
  if (raw < 10_000) return Math.round(raw / 500) * 500;
  if (raw < 100_000) return Math.round(raw / 5_000) * 5_000;
  if (raw < 1_000_000) return Math.round(raw / 10_000) * 10_000;
  if (raw < 10_000_000) return Math.round(raw / 100_000) * 100_000;
  return Math.min(DAU_MAX, Math.round(raw / 1_000_000) * 1_000_000);
}

export function formatDauKorean(dau: number): string {
  if (dau >= 100_000_000) return `${(dau / 100_000_000).toFixed(dau % 100_000_000 === 0 ? 0 : 1)}억`;
  if (dau >= 10_000) {
    const man = dau / 10_000;
    return `${man >= 100 ? Math.round(man).toLocaleString('ko-KR') : Number(man.toFixed(1)).toLocaleString('ko-KR')}만`;
  }
  return `${(dau / 1_000).toFixed(dau % 1_000 === 0 ? 0 : 1)}천`;
}

export function formatTps(tps: number): string {
  if (tps >= 1_000_000) return `${(tps / 1_000_000).toFixed(2)}M`;
  if (tps >= 10_000) return `${(tps / 1_000).toFixed(1)}k`;
  if (tps >= 100) return Math.round(tps).toLocaleString('ko-KR');
  return tps.toFixed(1);
}

export function formatPercent(ratio: number, digits = 1): string {
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatAvailability(ratio: number): string {
  if (ratio <= 0) return '0.000%';
  if (ratio >= 0.99995) return '99.995%+';
  return `${(ratio * 100).toFixed(3)}%`;
}

export function formatMs(ms: number): string {
  if (ms >= 10_000) return '10,000 ms (한계)';
  if (ms >= 1_000) return `${(ms / 1_000).toFixed(2)} s`;
  if (ms >= 100) return `${Math.round(ms)} ms`;
  return `${ms.toFixed(1)} ms`;
}

export function formatUsd(usd: number): string {
  if (usd >= 10_000) return `$${Math.round(usd).toLocaleString('en-US')}`;
  if (usd >= 100) return `$${Math.round(usd).toLocaleString('en-US')}`;
  return `$${usd.toFixed(1)}`;
}

/** 지표 칸에 크게 보이는 짧은 표기. 정확한 값은 상세 화면과 스크린 리더에 준다. */
export const formatMsShort = (ms: number) => (ms >= 9_999 ? '한계 초과' : ms >= 1_000 ? `${(ms / 1_000).toFixed(1)}초` : `${Math.round(ms)}ms`);
export const formatAvailabilityShort = (ratio: number) => `${(Math.floor(ratio * 10_000 + 1e-6) / 100).toFixed(2)}%`;
export const formatUsdShort = (usd: number) => (usd >= 1_000_000 ? `$${(usd / 1_000_000).toFixed(1)}M` : `$${Math.round(usd).toLocaleString('en-US')}`);

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ko-KR', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const NODE_TYPE_LABELS: Record<NodeType, string> = {
  client: '클라이언트',
  cdn: 'CDN',
  lb: '로드밸런서',
  api: 'API 서버',
  cache: '캐시',
  mq: '메시지 큐',
  worker: '워커',
  db: '데이터베이스',
  storage: '스토리지',
};

export const TIER_LABELS: Record<Tier, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  xlarge: 'XLarge',
  managed: 'Managed',
};

export const MQ_ENGINE_LABELS: Record<MqEngine, string> = {
  kafka: 'Kafka',
  redis_streams: 'Redis Streams',
  rabbitmq: 'RabbitMQ',
};

export const HARNESS_STATE_LABELS: Record<HarnessState, string> = {
  DIAGNOSING: '진단 중',
  ANALYZING_RAG: '패턴 근거 검색',
  PROPOSING_PATCH: '패치 생성',
  AWAITING_APPROVAL: 'HITL 승인 대기',
  APPLYING_AND_RESIMULATING: '적용·재시뮬레이션',
  VERIFIED: '검증 완료',
  ROLLING_BACK: '롤백 수행',
  RETRYING: '재시도 준비',
  FAILED_SAFE: '안전 중단 (원본 유지)',
};

export const DIAGNOSIS_LABELS: Record<Diagnosis['code'], { label: string; severity: 'critical' | 'warn' | 'ok' }> = {
  SYNC_OUTAGE: { label: '동기 경로 중단', severity: 'critical' },
  SATURATION: { label: '용량 포화', severity: 'critical' },
  SPOF: { label: '단일 장애점 (SPOF)', severity: 'warn' },
  STAMPEDE_RISK: { label: '캐시 스탬피드 위험', severity: 'warn' },
  QUEUE_BACKLOG: { label: '큐 적체 발생', severity: 'warn' },
  HIGH_LATENCY: { label: '높은 응답 지연', severity: 'warn' },
  HEALTHY: { label: '정상', severity: 'ok' },
};
