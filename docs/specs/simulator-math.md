# Simulator Math
구현 SSOT: `shared/simulator/`. 모든 카탈로그 수치는 비교용 근사이며 벤더 견적이 아니다.

- `peakTps = DAU * 30 / 86400 * peakFactor`
- 유효 용량 `cap * r * (1 - 0.03*min(r-1,10))`
- 전파: 위상 정렬. client/cdn/lb/mq는 분배, api/worker는 의존성마다 전량 호출. cdn은 히트분을 흡수한다.
- 캐시: `api→cache`와 `api→db`가 공존하면 DB 유입은 `(1-hit)`. `cache→db`는 미스만 전달. 캐시 Kill 시 히트율 0%로 바이패스(스탬피드).
- 지연: `min(10000, base/(1-ρ))`, `ρ>=1 → 10000`. p95 = 동기 최장 경로 합 × ln(20), 상한 10000.
- 비동기: mq + 소비자 지연, 백로그 증가율 `max(0, 유입-소비 용량)`.
- 가용성: `1-(1-a)^r` × 과부하 처리율 × 동기 의존성. async 의존성은 제외하므로 mq/worker Kill 시 API는 생존한다.
- SPOF: `replicas=1`이고 비관리형이며, Kill 시 동기 경로가 끊기거나 새 포화가 생기는 노드.
- 비용: 컴퓨팅 + 스토리지 + 이그레스(월 USD).
- 회귀 가드: 가용성 하락, p95 10% 이상 악화, SPOF 증가.
