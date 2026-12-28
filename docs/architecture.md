# Architecture (SSOT)

```
Browser (대문 `/`, 스튜디오 `/studio`) ── shared/simulator (로컬 실행, Workers CPU 0ms)
   │ /api/*                       MCP client │ /mcp
   ▼                                         ▼
Cloudflare Worker (Hono) ── harness/ ── mcp/ ── shared/{dsl,simulator,api}
   ├─ Rate Limit (쓰기·LLM·MCP 도구, IP당 60초 20회)
   ├─ Cache API(L1) → KV ARCHSIM_CACHE(L2)   Gemini 429 완충
   ├─ Vectorize archsim-patterns (768, cosine, <0.65 Fail-Closed)
   ├─ D1 archsim-db (snapshots, harness_runs, harness_step_logs, eval_runs)
   └─ Gemini API Free Tier (Structured Output, 기본 모델이 늦거나 막히면 예비 모델)
GitHub Actions ── evals/ (Python) ── shared/cli.ts
```

- `shared/dsl`: 스키마, 7대 불변식, 패치 적용기, 프리셋, Self-Correction.
- `shared/simulator`: 결정론적 수치 엔진, `DeltaReport`, 회귀 가드, 질문 버튼의 조건과 답(`experiments.ts`).
- `web/`: 대문은 React Flow를 싣지 않고, 스튜디오에서만 내려받는다.
- `shared/api`: Worker↔Web↔Evals 계약.
- 신뢰 경계: LLM 출력은 항상 Zod + 불변식 검증 후에만 사용한다. 근거가 없으면 패치를 제안하지 않는다(Fail-Closed).
- 패치 적용은 HITL 1회용 승인 토큰을 요구하며, 회귀 시 롤백한다.

세부: [DSL](specs/dsl-spec.md) · [시뮬레이터](specs/simulator-math.md) · [MCP/Harness/Eval](specs/mcp-harness-eval-spec.md)
