import type { PresetId } from '@shared/dsl';

/** 예시 설계도의 화면 이름. 대문과 스튜디오가 함께 쓴다. */
export const PRESET_LABELS: Record<PresetId, { full: string; hint: string }> = {
  'commerce-500k': { full: '커머스 50만 DAU', hint: '조회는 캐시로, 주문은 Kafka로' },
  'realtime-chat': { full: '실시간 채팅', hint: 'Redis Streams로 메시지 전달' },
  'url-shortener': { full: 'URL 단축기', hint: '읽기가 대부분인 단순한 구조' },
};
