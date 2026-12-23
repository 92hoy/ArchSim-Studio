export interface Pattern {
  id: string;
  title: string;
  snippet: string;
}

/** RAG 근거 말뭉치. 일반적으로 알려진 설계 패턴이며 특정 벤더의 성능 수치를 담지 않는다. */
export const PATTERNS: Pattern[] = [
  { id: 'db-replication', title: '데이터베이스 이중화', snippet: '단일 데이터베이스는 단일 장애점(SPOF)이다. replicas를 2 이상으로 늘려 복제본과 자동 장애 조치를 두면 한 노드가 죽어도 동기 요청 경로가 유지된다.' },
  { id: 'stateless-api-redundancy', title: 'API 서버 다중화', snippet: 'API 서버를 무상태로 만들고 로드밸런서 뒤에 2대 이상 배치한다. 인스턴스 장애와 무중단 배포를 견디며 단일 장애점을 제거한다.' },
  { id: 'lb-redundancy', title: '로드밸런서 이중화', snippet: '로드밸런서가 한 대면 진입점 전체가 단일 장애점이 된다. 관리형 로드밸런서를 쓰거나 2대 이상으로 이중화한다.' },
  { id: 'managed-tier', title: '관리형 서비스 전환', snippet: '운영 인력이 적으면 데이터베이스, 캐시, 메시지 큐를 managed 티어로 옮겨 내장 이중화와 장애 조치를 활용한다. 비용과 가용성을 함께 비교한다.' },
  { id: 'cache-aside', title: 'Cache-Aside 읽기 캐시', snippet: '읽기가 많은 서비스는 API가 캐시를 먼저 조회하고 미스일 때만 데이터베이스를 읽는다. 데이터베이스 부하와 응답 지연이 함께 줄어든다.' },
  { id: 'stampede-protection', title: '캐시 스탬피드 방어', snippet: '캐시가 만료되거나 장애가 나면 요청이 한꺼번에 데이터베이스로 몰린다. 요청 병합(single flight), TTL 지터, 만료 전 갱신으로 막고 캐시를 이중화한다.' },
  { id: 'cache-failure-headroom', title: '캐시 장애 대비 DB 여유 용량', snippet: '캐시 히트율이 0%가 되어도 데이터베이스가 버티도록 복제본이나 티어를 늘려 여유 용량을 둔다. 여유가 없으면 캐시 장애가 데이터베이스 포화로 번진다.' },
  { id: 'cache-replication', title: '캐시 클러스터 이중화', snippet: '캐시 노드를 2개 이상으로 복제하면 한 노드의 장애가 전체 캐시 미스와 스탬피드로 이어지지 않는다.' },
  { id: 'db-read-replica', title: '읽기 복제본 분산', snippet: '데이터베이스가 읽기로 포화되면 읽기 복제본을 늘려 조회를 분산한다. 복제 지연을 허용할 수 있는 조회부터 옮긴다.' },
  { id: 'db-vertical-scale', title: '데이터베이스 수직 확장', snippet: '쓰기 병목으로 데이터베이스 사용률이 1에 가까우면 더 큰 티어로 올린다. 샤딩보다 단순하므로 먼저 검토할 수 있는 선택지다.' },
  { id: 'write-buffering', title: '큐를 이용한 쓰기 버퍼링', snippet: '순간적인 쓰기 폭주는 메시지 큐에 적재하고 워커가 일정한 속도로 데이터베이스에 반영한다. 데이터베이스 포화를 막고 API 응답을 빠르게 유지한다.' },
  { id: 'consumer-scaling', title: '큐 컨슈머 확장', snippet: '메시지 유입이 소비 용량보다 크면 큐 백로그가 계속 쌓인다. 워커 replicas나 티어를 늘려 소비 용량을 유입량보다 크게 유지한다.' },
  { id: 'backlog-monitoring', title: '큐 백로그 관측과 자동 확장', snippet: '컨슈머 지연(lag)과 백로그 증가율을 감시해 워커를 자동 확장한다. 적체를 처리하려면 평상시 유입량보다 큰 소비 여유가 필요하다.' },
  { id: 'dead-letter-queue', title: 'Dead Letter Queue', snippet: '반복해서 실패하는 메시지는 별도 큐로 옮겨 정상 메시지 처리가 막히지 않게 한다. 재시도 횟수를 제한하고 소비자는 멱등하게 만든다.' },
  { id: 'async-decoupling', title: '비동기 분리로 장애 격리', snippet: '알림, 정산, 팬아웃처럼 즉시 응답이 필요 없는 작업은 메시지 큐 뒤의 워커로 분리한다. 워커가 죽어도 동기 API 요청은 계속 처리된다.' },
  { id: 'cdn-offload', title: 'CDN 정적 자산 오프로드', snippet: '이미지, 스크립트 같은 정적 자산을 CDN 엣지에서 응답하면 원본 트래픽과 이그레스 비용, 사용자 지연 시간이 줄어든다.' },
  { id: 'object-storage-media', title: '미디어 객체 스토리지 분리', snippet: '대용량 파일은 API 서버나 데이터베이스가 아니라 객체 스토리지에 저장하고 CDN으로 배포한다. 업로드는 클라이언트가 직접 수행하게 한다.' },
  { id: 'latency-critical-path', title: '동기 임계 경로 단축', snippet: '지연 시간은 가장 긴 동기 호출 경로가 결정한다. 불필요한 동기 호출을 제거하거나 비동기로 바꾸고 순차 의존성을 줄인다.' },
  { id: 'latency-utilization', title: '사용률 관리로 대기 지연 억제', snippet: '사용률이 1에 가까워질수록 대기열 지연이 급격히 커진다. 병목 노드의 replicas나 티어를 늘려 피크에서도 여유를 남긴다.' },
  { id: 'horizontal-autoscaling', title: 'API 수평 확장', snippet: '피크 트래픽에 API가 포화되면 무상태 인스턴스를 늘린다. 뒤쪽 데이터베이스와 캐시가 늘어난 처리량을 감당하는지 함께 확인한다.' },
  { id: 'circuit-breaker', title: '서킷 브레이커와 타임아웃', snippet: '느리거나 죽은 동기 의존성은 타임아웃과 서킷 브레이커로 빠르게 차단한다. 장애가 호출자로 번지는 연쇄 장애를 막는다.' },
  { id: 'graceful-degradation', title: '기능 저하 운영', snippet: '부가 기능의 의존성이 실패하면 핵심 응답은 유지하고 캐시된 값이나 축소된 화면을 제공한다. 핵심 경로와 부가 경로를 분리해 설계한다.' },
  { id: 'realtime-fanout', title: '실시간 채팅 팬아웃', snippet: '실시간 채팅은 WebSocket 게이트웨이가 메시지를 스트림에 기록하고 팬아웃 워커가 전달과 저장을 맡는다. 접속 상태는 캐시에 둔다.' },
  { id: 'commerce-order-flow', title: '커머스 주문 처리', snippet: '쇼핑몰은 상품 조회를 CDN과 캐시로 흡수하고, 주문은 데이터베이스에 기록한 뒤 메시지 큐로 결제 후속 처리와 재고 갱신을 비동기로 수행한다.' },
  { id: 'read-heavy-shortener', title: '읽기 위주 단축 URL 서비스', snippet: '단축 URL처럼 읽기가 압도적인 서비스는 로드밸런서, 무상태 API, 캐시, 데이터베이스로 단순하게 구성하고 캐시 히트율을 높인다.' },
];
