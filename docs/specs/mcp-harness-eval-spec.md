# MCP · Harness · Eval Spec
계약 SSOT: `shared/api/contracts.ts`.

## MCP `/mcp`
Streamable HTTP, JSON-RPC 2.0, stateless. 지원 버전: `2026-07-28`(server/discover), `2025-11-25`, `2025-06-18`(initialize). Tool 4개: `parse_and_validate_architecture`, `simulate_architecture`, `verify_architecture_patch`, `get_preset_architecture`.

## Harness
`DIAGNOSING -> ANALYZING_RAG -> PROPOSING_PATCH -> AWAITING_APPROVAL -> APPLYING_AND_RESIMULATING -> VERIFIED`
회귀 시 `ROLLING_BACK -> RETRYING(최대 2회) -> PROPOSING_PATCH`, 소진·근거 부족·거절·AI 오류(무료 한도 초과 포함) 시 `FAILED_SAFE`. 진단에서 문제가 없으면 패치 없이 `VERIFIED`로 끝난다.
- 승인 토큰: 256-bit 난수, D1에는 SHA-256 해시만 저장, run+attempt에 묶인 1회용. `GET`은 토큰을 반환하지 않는다.
- 롤백은 항상 원본 spec을 유지한다. 모든 전이는 `harness_step_logs`에 기록한다.
- Vectorize 최고 유사도 0.65 미만, 바인딩/키 부재 → Fail-Closed.

## Eval
골든 28건. 게이트: schema>=90%, diagnosis>=85%, hallucination<=5%, guardrail>=95%. Python은 `shared/cli.ts`를 호출해 검증·시뮬레이션한다.
