import { type Diagnosis, RAG_MIN_SIMILARITY, type RagSource } from '@shared/api/contracts';

/** 임계값 이상만 근거로 인정한다(경계값 0.65는 포함). */
export const selectEvidence = (sources: RagSource[]) => sources.filter((s) => s.score >= RAG_MIN_SIMILARITY);

const QUERY_TERMS: Record<Diagnosis['code'], string> = {
  SPOF: '단일 장애점 제거와 이중화',
  SATURATION: '용량 포화와 수평 확장',
  STAMPEDE_RISK: '캐시 스탬피드 방어와 데이터베이스 보호',
  QUEUE_BACKLOG: '메시지 큐 백로그 해소와 컨슈머 확장',
  SYNC_OUTAGE: '동기 의존성 장애 격리와 복구',
  HIGH_LATENCY: '높은 지연 시간 단축',
  HEALTHY: '',
};

/** 노드 ID 같은 사용자 문자열을 빼고 진단 의미만으로 검색한다. */
export const evidenceQuery = (diagnoses: Diagnosis[]) => diagnoses.map((d) => QUERY_TERMS[d.code]).filter(Boolean).join(', ');
