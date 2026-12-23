# DSL Spec
구현 SSOT: `shared/dsl/`.

- `ArchSpec { version:'1.0', name, description?, nodes[1..40], edges[0..120] }` — strict(모르는 필드 거부).
- 노드: `client cdn lb api cache mq worker db storage`, `tier: small|medium|large|xlarge|managed`, `replicas: 1..20`.
- `mq`는 `meta.engine: kafka|redis_streams|rabbitmq`가 필수이며 KRR Pulse `drilldownUrl`은 상수로 주입된다.
- 엣지: `{ id, source, target, mode: sync|async }`.

| 불변식 | 규칙 |
|---|---|
| DUP_ID | 노드/엣지 ID 유일 |
| DANGLING_EDGE | 엣지 양 끝 노드 존재 |
| NO_CLIENT_ENTRY | client 존재 및 출발 엣지 보유 |
| ISOLATED_NODE | 모든 노드가 client에서 도달 가능 |
| SYNC_CYCLE | sync 엣지만으로 순환 금지 |
| FORBIDDEN_DIRECT_LINK | 허용 링크 표(`ALLOWED_LINKS`) 외 금지 |
| MQ_MODE_MISMATCH | mq 접점은 async, async는 mq 접점만 |

- 패치 `ArchPatch { title, rationale, ops[1..20] }`: `add_node remove_node update_node add_edge remove_edge`. 적용기는 불변이며 결과를 재검증한다.
- Self-Correction: 최초 1회 + 교정 최대 2회. 이후 실패로 닫는다.
