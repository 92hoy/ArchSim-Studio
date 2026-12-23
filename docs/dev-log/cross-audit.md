# 교차 감사 보고서 — ArchSim Studio (`main` 브랜치)

- **감사 대상**: `main` 기준 워크트리(`92hoy/archsim-audit`, 읽기 전용 코드 감사 — 소스 코드 무수정)
- **감사 일시**: 2026-12-23
- **실행 검증 환경**: Node `v22.24.0`, Python `3.12.16` (`uv`), `CI=true`
- **기준선 테스트 실측 결과**:
  - `npm run typecheck`: 통과 (`tsconfig.json`, `tsconfig.worker.json`, `tsconfig.web.json` 0 errors)
  - `npm run test`: 통과 (8개 파일, 106 tests passed)
  - `npm run build`: 통과 (`vite build`)
  - `evals` pytest (`uv run --python 3.12 pytest -v`): 통과 (19 tests passed)
- **표기 원칙**: 모든 항목에서 **확인된 사실**(코드 정독·테스트·재현 프로브·공식 문서)과 **추정/리스크**(운영 환경 가정 포함)를 구분해 기술한다.

---

## 요약: 발견 목록 (총 13건 — Critical 0 / High 2 / Medium 5 / Low 6)

| ID | 심각도 | 항목 | 위치 | 한 줄 요약 |
|---|---|---|---|---|
| F-01 | **high** | 6. API 보안 | `worker/index.ts:15-28`, `worker/http.ts:8-17` | `/api/*`에 `Origin` 및 `Content-Type: application/json` 검증 부재 — 타 사이트 `text/plain` 단순 POST로 D1 스냅샷 오염 및 Gemini/KV 한도 소진 가능 (실측 201) |
| F-02 | **high** | 7. Gemini 모델 | `worker/gemini.ts:7-16,56-76`, `evals/llm_judge.py:26-28,118-199,303-353` | 운영(`gemini-helium`, Interactions API, `thinking_level: low`, `response_format.schema`, RAG+Self-Correction)과 Eval(`gemini-4-hydrogen`, 레거시 `generateContent`, 스키마 미강제, 기본 `high` thinking)이 전면 불일치 |
| F-03 | **medium** | 6. MCP 보안/성능 | `worker/index.ts:30`, `mcp/tools.ts:54-58`, `shared/simulator/simulate.ts:154-164` | `/mcp`에 `RATE_LIMITER` 미적용 + `simulate_architecture`가 `simulate`/`diagnose` 중복 호출로 40노드·120엣지 시 로컬 워밍업 25~28ms 소요(Workers Free CPU 10ms 한도 초과 위험) |
| F-04 | **medium** | 2. Harness UI | `web/src/App.tsx:81-141,324-328` | 프리셋 전환 외 편집(생성·스냅샷 로드·인스펙터 수정·Kill) 시 대기 중 `harnessRun`이 초기화되지 않아 구버전 패치 승인 시 최신 캔버스를 덮어씀 |
| F-05 | **medium** | 2. Harness 전이 | `harness/machine.ts:109-123`, `worker/harness-store.ts:26-32` | `claim()`과 `move()`가 분리된 두 D1 호출로 실행되어 중단 시 `harness_runs.state`만 바뀌고 `harness_step_logs`/`failureReason` 누락 가능 |
| F-06 | **medium** | 6. MCP Origin | `mcp/server.ts:17,44-45,74-81` | `isAllowedOrigin`이 프로토콜(`https:` vs `http:`)을 검증하지 않아 `http://archsim-studio.hoy9209.workers.dev` 통과(실측 200); `OPTIONS` 프리플라이트/CORS 헤더 부재로 브라우저 MCP Inspector 연동 불가 |
| F-07 | **medium** | 8. 문서·구현 불일치 | `.github/workflows/offline-eval.yml:1-102`, `web/src/components/EvalTrustPanel.tsx:119-121` | UI·아키텍처는 GitHub Actions → `/api/eval` 전송을 전제하나 워크플로우에 업로드 단계가 없어 `eval_runs`가 수동 전송 전까지 영구 빈 상태 |
| F-08 | **low** | 1. Fail-Closed | `worker/routes/generate.ts:21-26`, `worker/cache.ts:11,28-35` | (a) 임베딩 상류 500 오류가 `503 LLM_UNAVAILABLE` 대신 `422 INSUFFICIENT_EVIDENCE`로 오분류(실측 확인, Fail-Closed는 유지). (b) 캐시 읽기 시 `sources.min(1)`·유사도·불변식 재검증 미수행 |
| F-09 | **low** | 2. Harness 회귀 | `shared/simulator/delta.ts:8,44` | `after.p95Ms >= before.p95Ms * (1 + 0.1)`의 IEEE-754 부동소수점 오차(`100 * 1.1 === 110.00000000000001`)로 정확히 +10% 악화 경계가 `false` 처리됨(실측 확인) |
| F-10 | **low** | 3. HITL 토큰 | `harness/machine.ts:115-116`, `worker/routes/harness.ts:29-39`, `web/src/components/HarnessPanel.tsx:113-137` | (a) `attempt >= 1`에서 임의의 `0.invalid`가 `401` 대신 `409` 반환. (b) 토큰 발급 응답에 `Cache-Control: no-store` 미설정. (c) 토큰 만료(TTL) 미정의. (d) 네트워크 오류 시 메모리 토큰 선삭제로 재시도 불가 |
| F-11 | **low** | 5. `shared/` 외부 중복 | `evals/deterministic.py:50-55`, `web/src/components/KpiHud.tsx:25`, `web/src/lib/format.ts:4-5` | 핵심 스키마/수식 중복은 없으나, Python에 `EVAL_GATES` 복제, UI에 `HIGH_LATENCY_P95_MS(500)`·슬라이더 범위 리터럴 반복, `ZodError -> ValidationIssue[]` 4곳 중복 |
| F-12 | **low** | 6·8. MCP/API 일관성 | `mcp/tools.ts:62-66`, `worker/index.ts:13-44`, `shared/api/contracts.ts:81-91` | (a) `verify_architecture_patch`가 `PATCH_ERROR` 시 `isError: false` 반환(실측 확인). (b) API 응답에 `X-Content-Type-Options: nosniff` 등 보안 헤더 미설정. (c) `EvalReportSchema`가 non-strict이며 서버가 `passed` 재검증 안 함 |
| F-13 | **low** | 8. 문서 최신화 | `docs/HANDOFF.md:2-3`, `mcp/client-configs.md:9`, `web/src/components/McpModal.tsx:32`, `docs/dev-log/wt-b.md:43` | `HANDOFF.md`의 Wave 1 진행 중 잔존, MCP 서버명 불일치(`archsim` vs `archsim-studio`), `wt-b.md`의 `patch.ts` 기존 수정 사항 미반영 |

---

## 항목별 감사 상세

### 1. Fail-Closed
**확인된 사실 (문제 없음 근거)**:
- **Vectorize 0.65 미만 / 빈 결과 / 바인딩 부재 / 키 부재**:
  - `worker/rag.ts:9-17`은 `!env.VECTORIZE || !env.GEMINI_API_KEY`이면 즉시 `[]`를 반환하고, 메타데이터(`title`, `snippet`) 누락 항목을 제외한 뒤 `harness/evidence.ts:4`의 `selectEvidence` (`s.score >= RAG_MIN_SIMILARITY`, `0.65`)로 필터링한다. `NaN >= 0.65`도 `false`다.
  - `worker/routes/generate.ts:18-26`은 `!apiKey`이면 `503 LLM_UNAVAILABLE`, `sources.length === 0`이면 `422 INSUFFICIENT_EVIDENCE`를 던져 `generateSpec`을 호출하지 않는다.
  - `harness/machine.ts:64-70,79-86`은 `retrieve` 예외·빈 근거·`proposePatch` 예외·Self-Correction 2회 실패 모두 `FAILED_SAFE`(`patch: null`, `resultSpec: null`, `approvalToken: null`)로 닫는다.
  - `worker/routes/generate.ts:28-39`은 `parseArchitecture`(Zod strict + 7대 불변식) 통과 전에는 캐시(`cache.write`)나 응답을 반환하지 않는다. 깨진 JSON 원문은 `parseArchitecture`가 `SCHEMA_ERROR` 메시지로만 요약하므로 LLM 원문이 응답에 새어 나가지 않는다.
- **LLM 결과가 새어 나가는 경로**: **발견되지 않음.**

#### F-08 (`low`) — 임베딩 상류 오류 코드 오분류 및 캐시 읽기 방어선
- **위치**: `worker/routes/generate.ts:21-26`, `worker/cache.ts:11,28-35`, `shared/api/contracts.ts:29`
- **확인된 사실**:
  1. `worker/routes/generate.ts:21-25`의 `retrieveEvidence(...).catch(...)`는 `GeminiError('RATE_LIMITED')`만 재던지고 `GeminiError('UNAVAILABLE')`(임베딩 API HTTP 500/타임아웃/키 오류)는 `[]`로 삼킨다. 프로브로 임베딩 호출에 HTTP 500을 주입한 결과 `503 LLM_UNAVAILABLE`이 아니라 `422 INSUFFICIENT_EVIDENCE`를 반환함을 실측 확인했다. (LLM 생성은 차단되므로 Fail-Closed 자체는 유지된다.)
  2. `worker/cache.ts:11,28-32`의 `CachedSchema = GenerateResponseSchema.omit({ cache: true })`는 `sources`에 `min(1)`이나 `score >= 0.65`를 강제하지 않으며(`worker/app.test.ts:93`에서도 `sources: []`가 캐시 히트로 통과), `spec`의 7대 불변식(`checkInvariants`)도 재실행하지 않는다.
- **추정/리스크**: 정상 경로에서는 `cache.write`가 검증된 결과만 기록하므로 즉시 누출은 없으나, 불변식 변경 후 `CACHE_VERSION` 갱신을 누락하거나 KV 데이터가 외부에서 오염되면 무근거·구버전 스펙이 반환될 수 있다.
- **재현 조건**: (a) `POST /api/generate` 요청 시 `batchEmbedContents`가 HTTP 500 반환 → `422 INSUFFICIENT_EVIDENCE` 응답. (b) KV에 `{ spec, corrections: 0, sources: [] }` 저장 후 `POST /api/generate` 호출 → `200` (`cache: "L2"`).
- **권장 수정**: `generate.ts:22`에서 `error instanceof GeminiError` 전체(`RATE_LIMITED` 및 `UNAVAILABLE`)를 재던져 상류 장애를 `503 LLM_UNAVAILABLE`로 정확히 구분한다. `CachedSchema`에 `sources: z.array(RagSourceSchema).min(1)`과 `score >= RAG_MIN_SIMILARITY`, 그리고 `checkInvariants(spec).length === 0` 검증을 추가한다.

---

### 2. Harness
**확인된 사실 (문제 없음 근거)**:
- **회귀 4종 롤백**: `shared/simulator/delta.ts:43-45`가 가용성 하락(`delta.availability < -EPSILON`), p95 10% 악화, SPOF 증가(`delta.spofCount > 0`)를 `verdict: 'regressed'`로 판정하고, `harness/machine.ts:102-105,124-136`이 스키마/불변식 오류(`evaluated.ok === false`)와 회귀(`verdict === 'regressed'`) 모두 `ROLLING_BACK`으로 전이한다.
- **재시도 최대 2회**: `MAX_HARNESS_RETRIES = 2` (`shared/api/contracts.ts:11`). `attempt` 0(최초) → 1(재시도 1) → 2(재시도 2) 후 회귀 시 `rolledBack.attempt >= 2`로 `FAILED_SAFE` 종료(`harness/machine.ts:132`). `machine.test.ts:103-110`으로 3회 롤백·2회 재시도 후 종료 검증 완료.
- **원본 불변**: `shared/dsl/patch.ts:29`가 `structuredClone(spec)` 복사본에만 연산을 적용하고, `harness/machine.ts:20`의 `RunChanges` 타입이 `spec` 변경을 원천 차단하며, `VERIFIED` 외 상태에서는 `resultSpec`이 항상 `null`이다.
- **허용 전이 검증**: `harness/machine.ts:8-24`의 `TRANSITIONS` 표가 모든 `move()` 호출을 검사한다.

#### F-04 (`medium`) — 캔버스 변경 시 대기 중 Harness HITL 상태 미초기화
- **위치**: `web/src/App.tsx:81-141,324-328`
- **확인된 사실**: `handleSelectPreset`(`App.tsx:86-87`)만 `setHarnessRun(null); setApprovalToken(null);`을 호출한다. 반면 `handleGeneratedSpec`(`93-100`), `handleLoadedSnapshot`(`125-133`), `InspectorPanel`의 `onSpecChange`(`324-328`), `handleToggleKill`(`103-105`), `setWorkload`(`224`)는 진행 중인 `harnessRun`과 `approvalToken`을 비우지 않는다.
- **재현 조건**:
  1. 「AI 하네스」 탭에서 실행 시작 → `AWAITING_APPROVAL` 카드 표시.
  2. 「인스펙터」 탭으로 이동해 노드 티어/레플리카를 수동 변경하거나, 스냅샷을 불러오거나, 자연어 생성으로 새 아키텍처를 적용.
  3. 다시 「AI 하네스」 탭으로 돌아가 기존 카드의 「승인 및 적용」 클릭 → 서버가 구버전 `run.spec` 기준으로 계산한 `resultSpec`을 반환하고 `handleVerifiedSpec`이 최신 캔버스 상태를 덮어쓴다.
- **권장 수정**: `spec`·`workload`·`killed`가 외부(프리셋·생성·스냅샷·인스펙터·Kill·워크로드)에서 변경될 때 진행 중인 `harnessRun`을 초기화하거나, 카드에 "현재 캔버스와 기준 스펙이 달라졌습니다" 경고를 띄우고 승인 버튼을 비활성화한다.

#### F-05 (`medium`) — `claim()`과 `move()` 사이 비원자 구간으로 인한 상태/로그 불일치 가능성
- **위치**: `harness/machine.ts:109-123`, `worker/harness-store.ts:26-32`
- **확인된 사실**: `resolveApproval`은 먼저 `store.claim()`으로 `harness_runs.state`를 `APPLYING_AND_RESIMULATING`(또는 거절 시 `FAILED_SAFE`)으로 바꾸고 `approval_token_hash = NULL`로 지운 뒤, 별도의 `store.load()`와 `move()`(`db.batch`)에서 `harness_step_logs`를 삽입하고 `run_json`을 갱신한다.
- **추정/리스크**: `claim()` 성공 직후 Worker가 예외/타임아웃으로 중단되면(특히 거절 경로 포함), `harness_runs.state`는 변경되었으나 `harness_step_logs`에는 해당 전이 로그가 없고 `run_json.failureReason`도 `null`인 반쪽 상태가 영구 남는다(WT-A dev-log에서도 `APPLYING_AND_RESIMULATING` 잔류 가능성을 인지). 단, 원본 `spec` 불변성과 토큰 1회성은 훼손되지 않는다.
- **재현 조건**: `store.claim()` 성공 직후 `store.load()` 또는 첫 번째 `store.save()`에서 D1 일시 오류/Worker 중단 발생 시 `GET /api/harness/:runId`의 `state`와 `steps` 마지막 항목이 불일치한다.
- **권장 수정**: `claim()` 단계에서 `db.batch`로 상태 전이 + 토큰 무효화 + `harness_step_logs` 삽입(또는 SQL `UPDATE ... RETURNING` / 조건부 트리거)을 결합하거나, 최소한 `reject` 경로에서는 `claim`과 동시에 `failureReason`과 `FAILED_SAFE` 단계 로그가 남도록 통합한다.

#### F-09 (`low`) — p95 +10% 회귀 경계의 IEEE-754 부동소수점 오차
- **위치**: `shared/simulator/delta.ts:8,44`
- **확인된 사실**: `delta.ts:44`는 `if (after.p95Ms >= before.p95Ms * (1 + P95_REGRESSION_RATIO) && delta.p95Ms > EPSILON)`로 검사한다. Node v22 실측 결과 `50 * (1 + 0.1) === 55.00000000000001`, `100 * (1 + 0.1) === 110.00000000000001`, `200 * (1 + 0.1) === 220.00000000000003`이므로 `before=100, after=110`(정확히 +10.0% 악화)일 때 조건이 `false`가 되어 `P95_REGRESSION`이 누락된다.
- **재현 조건**: `buildDeltaReport`에 `before.p95Ms = 100`, `after.p95Ms = 110`인 `SimResult` 전달 → `regressions`에 `P95_REGRESSION` 미포함.
- **권장 수정**: `after.p95Ms >= before.p95Ms * (1 + P95_REGRESSION_RATIO) - EPSILON`으로 수정해 가용성 비교(`-EPSILON`)와 일관되게 경계 오차를 흡수한다.

---

### 3. HITL 토큰
**확인된 사실 (문제 없음 근거)**:
- **난수 강도**: `worker/crypto.ts:15-18`이 `crypto.getRandomValues(new Uint8Array(32))` (256-bit CSPRNG)를 base64url(43자)로 인코딩하고, `harness/machine.ts:89`가 `${run.attempt}.${randomToken()}` 형식으로 발급한다.
- **해시만 저장**: `harness/machine.ts:91`과 `worker/harness-store.ts:21-22`가 SHA-256 hex(64자)만 `harness_runs.approval_token_hash`에 저장한다. `run_json`과 `harness_step_logs`에는 토큰 원문과 해시 모두 들어가지 않는다.
- **1회성·동시성·재사용 차단**: `worker/harness-store.ts:27-31`이 단일 SQL `UPDATE ... SET state = ?, approval_token_hash = NULL ... WHERE id = ? AND state = 'AWAITING_APPROVAL' AND approval_token_hash = ?`의 `meta.changes === 1`로 원자적 소비를 보장한다. 동시 요청 2건 중 정확히 1건만 성공하고 재사용은 `409 CONFLICT`를 반환함을 테스트(`worker/app.test.ts:144-152`)로 확인했다.
- **응답·로그·DOM 노출 차단**: `GET /api/harness/:runId`는 `state, run_json`만 조회하며 토큰을 반환하지 않는다(`worker/harness-store.ts:34-42`). `worker/index.ts:39` 오류 로그도 본문/토큰을 기록하지 않는다. 프론트엔드(`web/src/App.tsx:49`, `web/src/components/HarnessPanel.tsx`)는 토큰을 React 메모리에만 보관하며 DOM·`localStorage`·`sessionStorage`·URL에 노출하지 않는다.

#### F-10 (`low`) — HITL 토큰 부가 방어선 및 상태 코드·UX 세부 개선점
- **위치**: `harness/machine.ts:115-116`, `worker/routes/harness.ts:29-39`, `web/src/components/HarnessPanel.tsx:113-137`
- **확인된 사실**:
  1. `harness/machine.ts:115-116`은 실패 시 토큰 문자열의 선두 숫자(`/^(\d)\./`)만 보고 `< stored.attempt`이면 `409 CONFLICT`를 반환한다. 따라서 `attempt: 1` 상태에서 발급된 적 없는 위조 토큰 `0.fake`를 보내도 `401 UNAUTHORIZED` 대신 `409 CONFLICT`가 반환된다(시도 번호 정보는 이미 `GET /api/harness/:runId`에 공개되므로 비밀 유출은 아님).
  2. `POST /api/harness/start`와 `POST /api/harness/approve` 응답에 `Cache-Control: no-store` 헤더가 명시되지 않았다.
  3. 승인 토큰의 만료 시각(TTL)이 없어 `AWAITING_APPROVAL` 실행의 토큰이 무기한 유효하다(스펙에 TTL 요구사항은 없음).
  4. `web/src/components/HarnessPanel.tsx:119`가 네트워크 요청 전에 메모리 토큰을 `null`로 지우므로, 일시적 네트워크 오류나 `429 RATE_LIMITED`로 서버가 토큰을 소비하지 못한 경우에도 UI 버튼이 영구 비활성화되어 재제출할 수 없다(보안 측면에서는 안전하나 UX 제약).
- **권장 수정**: 토큰 발급 응답에 `Cache-Control: no-store`를 추가한다. 선택적으로 `approval_expires_at` TTL(예: 15~30분) 도입과, `HarnessPanel`에서 `NETWORK_ERROR`/`RATE_LIMITED` 등 미소비 오류 시 토큰 복원 또는 재실행 안내를 검토한다.

---

### 4. KRR Pulse 링크 및 외부 링크 `rel` 속성
**확인된 사실 (문제 없음 — 전 경로 검증 완료)**:
- **상수 강제**: `shared/dsl/schema.ts:6,15-19`에서 `KRR_PULSE_URL = 'https://krr-pulse.hoy9209.workers.dev/#/ai'`를 단일 상수로 정의하고 `MqMetaSchema`의 `drilldownUrl`을 `z.literal(KRR_PULSE_URL).default(KRR_PULSE_URL)` + `z.strictObject`로 고정했다.
- **LLM 출력 차단**: `worker/model-schema.ts:17`이 `default`가 있는 `drilldownUrl`을 모델 출력 스키마에서 제외하며, 설령 LLM이나 클라이언트가 임의 URL(`https://evil.example`, `javascript:...`)을 주입해도 서버(`parseArchitecture`)와 클라이언트(`web/src/lib/api.ts`의 `GenerateResponseSchema`/`HarnessActionResponseSchema`/`SnapshotSchema` 파싱 및 `InspectorPanel`의 `ArchPatchSchema`+`applyPatch`) 양측에서 `z.literal(KRR_PULSE_URL)`이 즉시 거부한다.
- **외부 링크 `rel` 속성**: 전체 저장소 검색 결과 앱 내 외부 `<a href>`는 `web/src/components/InspectorPanel.tsx:375-380` 단 1곳뿐이며, `href={selectedNode.meta.drilldownUrl}`, `target="_blank"`, `rel="noopener noreferrer"`가 정확히 지정되어 있다(`web/src/__tests__/app.test.tsx:138-147` 테스트 포함).

---

### 5. `shared/` 밖의 중복 스키마·수식 및 `worker/model-schema.ts` 파생 검증
**확인된 사실**:
- **`worker/model-schema.ts` 파생 여부**: **진짜 파생임을 확인.** `worker/model-schema.ts:10`이 `@shared/dsl`에서 import한 `ArchSpecSchema`/`ArchPatchSchema`에 직접 `z.toJSONSchema(schema, { io: 'input' })`를 호출한 뒤, Gemini Structured Output 호환을 위해 `oneOf`/`anyOf` 평탄화·`const`→`enum` 변환·`default` 필드(`drilldownUrl`) 제거만 수행한다. 실제 실행 출력(`toModelSchema(ArchSpecSchema)`, `toModelSchema(ArchPatchSchema)`)을 덤프해 하드코딩된 DSL 정의가 없음을 확인했다.
- **Worker / MCP / Web / Python 핵심 스키마·수식**:
  - **Worker**: 모든 API 스키마를 `@shared/api/contracts`·`@shared/dsl`에서 import(`worker/cache.ts:11`의 `CachedSchema`도 `GenerateResponseSchema.omit` 파생). 시뮬레이션 수식 없음.
  - **MCP**: `mcp/tools.ts:34-37`의 입력 스키마는 모두 `@shared/*` 스키마 조합이며, 모든 검증/시뮬레이션/진단/패치 검증을 `@shared/dsl`·`@shared/simulator`에 위임.
  - **Web**: `web/src/App.tsx`, `web/src/lib/api.ts`, `InspectorPanel.tsx`가 `@shared/*`만 호출. 시뮬레이션 수식 없음(`web/src/lib/format.ts`는 로그 슬라이더/표시 포매팅만 담당).
  - **Python**: `evals/bridge.py`로 `shared/cli.ts`를 호출해 검증·진단·패치 검증·리포트 검증을 수행하며, `evals/deterministic.py:165-287`의 `detect_hallucination`도 `shared/cli.ts` `json_schema` 응답에서 허용 필드·노드 타입·상수 URL을 동적 추출한다. (`apply_mutations`는 의도적 결함 시나리오 생성용 테스트 헬퍼, `JUDGE_RESPONSE_JSON_SCHEMA`는 Eval 심사기 전용 내부 스키마.)

#### F-11 (`low`) — `shared/` 밖 게이트 상수·UI 임계값·오류 변환 헬퍼의 소규모 중복
- **위치**: `evals/deterministic.py:50-55`, `web/src/components/KpiHud.tsx:25`, `web/src/lib/format.ts:4-5`, `web/src/components/ControlPanel.tsx:276-302`, `web/src/components/InspectorPanel.tsx:66-70,311-312`, `harness/issues.ts:4-5`
- **확인된 사실**:
  1. `evals/deterministic.py:50-55`에 `EVAL_GATES` 4개 임계값이 `shared/api/contracts.ts:79`와 별도로 복제되어 있다(`shared/cli.ts`가 `EVAL_GATES`를 반환하지 않음).
  2. `web/src/components/KpiHud.tsx:25`가 `shared/simulator/diagnose.ts:5`의 `HIGH_LATENCY_P95_MS`를 import하지 않고 `500`을 리터럴로 작성했다. `format.ts:4-5`의 `DAU_MIN`/`DAU_MAX` 및 슬라이더 `min`/`max`도 스키마 경계를 리터럴로 반복한다.
  3. `ZodError` → `ValidationIssue[]` 변환 로직이 `shared/dsl/invariants.ts:99-103`, `shared/cli.ts:22-25`, `harness/issues.ts:4-5`, `web/src/components/InspectorPanel.tsx:66-70` 4곳에 중복되어 있다.
- **재현 조건**: `shared/api/contracts.ts`의 `EVAL_GATES` 또는 `HIGH_LATENCY_P95_MS`를 변경할 경우 Python Eval 게이트나 UI 경고가 동기화되지 않는다.
- **권장 수정**: `shared/cli.ts`의 `json_schema`(또는 `meta`) 응답에 `EVAL_GATES`를 포함시켜 Python이 동적 참조하게 하고, `KpiHud.tsx`는 `HIGH_LATENCY_P95_MS`를 `@shared/simulator`에서 import하며, `zodIssues` 헬퍼를 `shared/dsl`에서 단일 export한다.

---

### 6. API / MCP 보안
**확인된 사실 (양호 항목)**:
- **입력 검증 & SQL 인젝션**: 모든 `/api/*` POST는 `readBody` + `z.strictObject` + `parseArchitecture`로 검증되며, 모든 D1 쿼리(`worker/harness-store.ts`, `snapshots.ts`, `eval.ts`)는 파라미터 바인딩(`.bind()`)만 사용한다. `/mcp`도 JSON-RPC 2.0 구조·ID·버전 헤더와 도구별 `z.strictObject`를 검증한다.
- **본문 크기 제한**: `worker/index.ts:15,30`의 `hono/body-limit`(64KB)이 `Content-Length`뿐 아니라 `Content-Length` 없는 스트리밍/청크 본문도 스트림에서 바이트를 누적해 차단함을 `node_modules/hono/dist/middleware/body-limit/index.js` 정독 및 스트리밍 >64KB 프로브로 확인했다(`/api/generate` → `400`, `/mcp` → `413`).
- **XSS**: `web/` 전체에 `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `javascript:` 링크가 없으며(테스트 파일의 `document.body.innerHTML` 단언만 존재), 모든 동적 문자열은 React JSX 텍스트로 이스케이프된다.
- **비밀값 노출**: `GEMINI_API_KEY`는 Worker(`worker/gemini.ts:30`)와 Python(`evals/llm_judge.py:135`) 모두 `x-goog-api-key` 헤더로만 전송되며 URL·로그·오류 본문에 포함되지 않는다. `worker/gemini.ts:39-42`는 상류 오류 본문을 폐기(`res.body?.cancel()`)하고 고정 메시지만 반환한다. `EVAL_INGEST_TOKEN`은 `constantTimeEqual`(SHA-256 + 상수시간 XOR)로 비교하며 미설정 시 `401` Fail-Closed다. `/api/health`는 바인딩/키의 boolean 존재 여부만 반환한다.

#### F-01 (`high`) — `/api/*`에 `Origin` 및 `Content-Type: application/json` 검증 부재 (Cross-Site 단순 요청 악용)
- **위치**: `worker/index.ts:15-28`, `worker/http.ts:8-17`
- **확인된 사실**:
  - `worker/index.ts`는 `/mcp`에만 `isAllowedOrigin`을 두고 `/api/*`에는 `Origin` 검증을 전혀 두지 않았다.
  - `worker/http.ts:8-11`의 `readBody`는 `Content-Type` 헤더를 확인하지 않고 `JSON.parse(await c.req.text())`를 실행한다.
  - 프로브로 `Origin: https://evil.example`, `Content-Type: text/plain`으로 `POST /api/snapshots`를 전송한 결과 **`201 Created`**로 D1에 스냅샷(`csrf-injected`)이 저장됨을 실측 확인했다.
- **추정/리스크**: 브라우저는 `Content-Type: text/plain` POST를 CORS 단순 요청으로 취급해 preflight 없이 서버로 전송한다. 공격자 웹페이지 방문자의 브라우저를 경유해 `POST /api/generate`, `POST /api/harness/start`, `POST /api/snapshots`를 자동 호출하면 응답을 읽지 못하더라도 (1) 프로젝트 전체의 Gemini API 무료 티어 RPD/RPM 한도 및 KV 일일 무료 쓰기(1,000회/일) 한도 고갈, (2) D1 공개 스냅샷 목록 오염·무료 용량 소진, (3) 피해자 IP의 레이트 리밋 소진이 가능하다.
- **재현 조건**: 임의 출처(`https://evil.example`)에서 `fetch('https://archsim-studio.hoy9209.workers.dev/api/snapshots', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ name: 'spam', spec, workload }) })` 실행 → preflight 없이 `201` 성공.
- **권장 수정**:
  1. `/api/*`의 모든 쓰기(POST) 요청에 대해 `Content-Type`이 `application/json`인지 검사하고 아니면 `400 INVALID_REQUEST`(또는 `415`)로 거부한다(브라우저 단순 요청 원천 차단).
  2. `Origin` 헤더가 존재하는 `/api/*` 요청은 동일 출처/허용 출처(`https://archsim-studio.hoy9209.workers.dev`, `http://localhost:*`, `http://127.0.0.1:*`)만 허용하고 나머지는 `403`으로 거부한다(`/api/eval` CI 호출처럼 `Origin` 없는 서버 요청은 허용).

#### F-03 (`medium`) — `/mcp` 레이트 리밋 미적용 및 40노드 시뮬레이션 Workers Free CPU(10ms) 초과 위험
- **위치**: `worker/index.ts:30`, `mcp/tools.ts:54-58`, `shared/simulator/simulate.ts:154-164`, `shared/simulator/diagnose.ts:9,22`
- **확인된 사실**:
  1. `worker/index.ts:30`은 `/mcp`에 `rateLimit` 미들웨어를 적용하지 않았다.
  2. `mcp/tools.ts:57`의 `simulate_architecture`는 `simulate(spec, ...)`를 호출한 뒤 곧바로 `diagnose(spec, ...)`를 호출한다. `diagnose`는 내부에서 `simulate()`를 다시 호출하고, `cache` 노드가 있으면 스탬피드 검사를 위해 `simulate()`를 세 번째로 호출한다. 각 `simulate()`는 `findSpofs()`에서 단일 레플리카 노드(최대 39개)마다 `runCore()`와 `buildDag()`를 반복 수행한다.
  3. 로컬 Node v22 워밍업 후 실측 결과 40노드 체인 `simulate_architecture`가 **15.7~19.0ms**, 40노드·120엣지(캐시+DB 포함) 호출이 **25.4~27.9ms** 소요되었다.
- **추정/리스크**: Cloudflare Workers Free 플랜의 요청당 CPU 시간 한도는 **10ms**다. 실측 25~28ms는 Workers Free에서 1102 CPU 초과 오류를 유발할 가능성이 높으며, `/mcp`에 레이트 리밋이 없어 의도적 대량 호출 시 일일 무료 요청 한도(10만/일) 소진 벡터가 된다. (단, 실제 Workers 런타임 CPU 프로파일은 배포 환경에서 측정 필요.)
- **재현 조건**: 40노드(단일 레플리카 API 37 + client + cache + db), 120엣지 스펙으로 `POST /mcp` `simulate_architecture` 연속 호출.
- **권장 수정**:
  1. `/mcp`에도 `rateLimit` 미들웨어(또는 MCP 전용 완화된 한도)를 적용한다.
  2. `diagnose()`가 이미 계산된 `SimResult`를 선택 인자로 받아 중복 `simulate()` 호출을 제거하고, `buildDag(spec)` 결과를 `runCore`/`findSpofs` 간에 1회만 계산해 재사용하도록 최적화한다.

#### F-06 (`medium`) — `/mcp` Origin 프로토콜 미검증 및 브라우저 CORS preflight 미지원
- **위치**: `mcp/server.ts:17,44-45,74-81`
- **확인된 사실**:
  1. `isAllowedOrigin`은 `new URL(origin).hostname`만 검사하고 `protocol`을 확인하지 않는다. 프로브로 `Origin: http://archsim-studio.hoy9209.workers.dev`(평문 HTTP)를 전송한 결과 `200` 통과함을 실측 확인했다.
  2. `mcp/server.ts:45`는 `POST` 외 모든 메서드를 `405`로 거부하며 `Access-Control-Allow-Origin` 응답 헤더를 설정하지 않는다. 프로브로 `Origin: http://localhost:6274`의 `OPTIONS` 프리플라이트를 보낸 결과 `405`, `Access-Control-Allow-Origin: null`임을 확인했다.
- **추정/리스크**: `mcp/server.test.ts:27`이 `http://localhost:6274`(MCP Inspector)를 허용 대상으로 테스트하고 있으나, 실제 브라우저 환경에서 MCP Inspector가 `https://archsim-studio.hoy9209.workers.dev/mcp`로 요청하면 CORS preflight(`OPTIONS`) 실패로 차단된다.
- **재현 조건**: (a) `Origin: http://archsim-studio.hoy9209.workers.dev`로 `POST /mcp` → `200`. (b) `Origin: http://localhost:6274`로 `OPTIONS /mcp` → `405`.
- **권장 수정**: 운영 호스트는 `https:` 스킴만 허용하고(`http:`는 `localhost`/`127.0.0.1`/`[::1]`에 한정), 브라우저 MCP 클라이언트를 지원할 경우 허용된 Origin에 한해 `OPTIONS` 204 및 `Access-Control-Allow-Origin`/`Allow-Headers`(MCP 헤더 포함)를 응답한다.

#### F-12 (`low`) — MCP `verify_architecture_patch` `isError` 불일치, 보안 헤더 및 `EvalReportSchema` 보강
- **위치**: `mcp/tools.ts:62-66`, `worker/index.ts:13-44`, `shared/api/contracts.ts:81-91`, `worker/routes/eval.ts:16`
- **확인된 사실**:
  1. `mcp/tools.ts:64`는 `verifyPatch`가 `{ ok: false, issues }` (`PATCH_ERROR` 등)를 반환해도 `result({ ... }, false)`로 `isError: false`를 돌려준다(프로브 실측 확인). 반면 같은 도구의 스키마 오류나 `simulate_architecture`의 불변식 오류는 `isError: true`다.
  2. `worker/index.ts`에 `X-Content-Type-Options: nosniff` 등 기본 HTTP 보안 헤더 미들웨어가 없다.
  3. `EvalReportSchema`는 `z.object`(non-strict)이며 `total` 하한(`min(0)`)이나 `passed`↔`metrics` 일관성 검증이 없다(단, `EVAL_INGEST_TOKEN` 인증된 CI만 호출 가능).
- **권장 수정**: `verify_architecture_patch`에서 `verified.ok === false`일 때 `invalid(verified.issues)`(`isError: true`)를 반환하거나 도구 설명에 명시하고, `worker/index.ts`에 `X-Content-Type-Options: nosniff`를 추가하며, `EvalReportSchema`를 `z.strictObject`로 강화한다.

---

### 7. Gemini 모델 비교 (`gemini-helium` vs `gemini-4-hydrogen`) 및 Eval 정렬 권고

#### 공식 문서 확인 결과 (`ai.google.dev` 및 Gemini API Docs MCP 기준, 2026-12)

| 항목 | `gemini-helium` (`worker/gemini.ts`) | `gemini-4-hydrogen` (`evals/llm_judge.py`) | `gemini-embedding-2` (`worker/gemini.ts`) |
|---|---|---|---|
| 포지션 / 출시 | `gemini-4-hydrogen`에서 파생된 후속 고효율 모델 (2026-12) | Gemini 4 GA 범용 에이전트·코딩 모델 (2026-11) | 멀티모달 임베딩 모델 (GA) |
| **무료 티어 (Free Tier)** | **지원 (무료)** — 입력·출력(thinking 포함)·암묵적 캐싱 무료 (Search/Maps 그라운딩·Batch/Flex는 유료 전용) | **지원 (무료)** — 입력·출력(thinking 포함)·암묵적 캐싱 무료 (Search/Maps 그라운딩·Batch/Flex는 유료 전용) | **지원 (무료)** — 텍스트·이미지·오디오·비디오 입력 무료 (Batch는 유료 전용) |
| 유료 단가 (참고, Standard / 1M tok) | 입력 $1.50 / 출력 $7.50 | 입력 $1.50 / 출력 $7.50 | 텍스트 입력 $0.20 |
| 컨텍스트 / 최대 출력 | 통합 1M / 동기 64K (long decode 최대 1M) | 통합 1M / 동기 64K (long decode 최대 1M) | — (768차원 `output_dimensionality` 지원) |
| Thinking 레벨 | `minimal`, `low`, `medium`, `high`(기본), `xhigh` | `low`, `medium`, `high`(기본), `xhigh` | — |
| **지원 API** | **Interactions API** (`/v1beta/interactions`, 권장) 및 **레거시 `generateContent`** (`/v1beta/models/gemini-helium:generateContent`) 모두 지원 | **Interactions API** (`/v1beta/interactions`, 권장) 및 **레거시 `generateContent`** (`/v1beta/models/gemini-4-hydrogen:generateContent`) 모두 지원 | `embedContent` / `batchEmbedContents` |
| Structured Output | Interactions API `response_format: { type: "text", mime_type: "application/json", schema }` (`Api-Revision: 2026-05-20`) 및 `generateContent` `responseJsonSchema` 모두 지원 | 동일 | — |

- **확인된 사실**: 두 생성 모델(`gemini-helium`, `gemini-4-hydrogen`)과 임베딩 모델(`gemini-embedding-2`) 모두 공식 Gemini Developer API **무료 티어**를 지원하므로 영구 0원 제약(`AGENTS.md` 1절)에는 위배되지 않는다. 또한 `worker/gemini.ts:56-73`의 Interactions API 와이어 포맷(`api-revision: 2026-05-20`, `response_format`, `steps[].type === 'model_output'`, `store: false`)은 2026년 5월 Interactions API 스키마 공식 문서와 일치한다.
- **참고**: `gemini-api-docs` 로컬 MCP 인덱스에는 2026-11 출시된 `gemini-4-hydrogen`까지 수록되어 있고, 2026-12 출시된 `gemini-helium`의 무료 티어·API 지원 여부는 공식 웹(`ai.google.dev`) 검색으로 확인했다. (실제 `GEMINI_API_KEY`가 없어 라이브 호출 테스트는 미실행.)

#### F-02 (`high`) — Eval이 운영 모델과 프로토콜·스키마 강제·프롬프트 파이프라인을 측정하지 못함
- **위치**: `worker/gemini.ts:7-16,56-76`, `worker/prompts.ts:17-34`, `evals/llm_judge.py:26-28,118-135,182-199,303-353`
- **확인된 사실**: 현재 `evals/llm_judge.py`의 `live-gemini` 모드는 운영(`worker/`)과 아래 **6가지**가 모두 달라, Eval이 통과해도 운영 `/api/generate`의 실제 품질·스키마 준수율을 대변하지 못한다.
  1. **모델 불일치**: 운영은 `gemini-helium`, Eval 기본값은 `gemini-4-hydrogen`.
  2. **API 프로토콜 불일치**: 운영은 Interactions API(`POST /v1beta/interactions`, `api-revision: 2026-05-20`, `store: false`), Eval은 레거시 `generateContent`(`:generateContent`).
  3. **Structured Output 강제 누락**: 운영은 `response_format.schema = toModelSchema(ArchSpecSchema)`로 문법 제약을 강제하지만, `evals/llm_judge.py:192-199`의 `generate_candidate_spec`은 `response_json_schema` 인자를 전달하지 않고 raw JSON Schema를 프롬프트 텍스트에만 삽입한다.
  4. **생성 파라미터 불일치**: 운영은 `thinking_level: 'low'`, `max_output_tokens: 16384`를 지정하지만, Eval은 미지정(모델 기본값 `thinking_level: 'high'`, 출력 상한 미지정).
  5. **프롬프트·RAG·Self-Correction 불일치**: 운영은 한국어 `GENERATE_SYSTEM` + `ALLOWED_LINKS` + Vectorize 근거(`evidence`) + `withSelfCorrection`(최대 2회 교정)을 거치지만, Eval은 별도 영어 프롬프트로 1회 생성만 수행한다.
  6. **시나리오 범위 및 자기 심사 편향**: `run_live_gemini`(`llm_judge.py:303-305`)는 `category == "diagnosis"` 10건만 생성하고 나머지 정상 시나리오 7건(`GS-22`~`GS-28`)은 정적 프리셋으로 남겨 `schemaValidity`/`hallucinationRate` 분모(17건)에 섞어 지표를 희석하며, 생성기와 심사기가 동일 `model` 인자를 공유한다.
- **권장 수정 (Eval이 운영 모델을 정확히 측정하기 위해 바꿀 것)**:
  1. **모델 SSOT 정렬**: `DEFAULT_GEMINI_MODEL`을 `gemini-helium`으로 통일(또는 `shared/` 상수/환경변수로 단일화)하고, 생성기(`GEMINI_GENERATOR_MODEL`, 기본 `gemini-helium`)와 심사기(`GEMINI_JUDGE_MODEL`, 예: `gemini-4-hydrogen` 또는 별도 지정)를 분리해 자기 심사 편향을 피한다.
  2. **API·설정 일치**: `evals/llm_judge.py` 생성기 호출을 운영과 동일한 Interactions API(`POST /v1beta/interactions`, `api-revision: 2026-05-20`, `store: false`, `thinking_level: 'low'`, `max_output_tokens: 16384`, `response_format.schema = toModelSchema(ArchSpecSchema)`)로 맞춘다. (`shared/cli.ts`에 `model_schema` op를 추가하면 Python이 `worker/model-schema.ts`와 동일한 평탄화 스키마를 중복 없이 가져올 수 있다.)
  3. **운영 파이프라인 측정**: 가능하면 Eval 후보 생성을 운영과 동일한 시스템 프롬프트(`ALLOWED_LINKS` + 고정 RAG 근거 fixture + `withSelfCorrection` 2회) 또는 배포된/로컬 `/api/generate` 엔드포인트 대상으로 실행해, 운영의 실제 1차 성공률과 교정 후 성공률을 함께 측정한다.
  4. **분모 분리**: `live-gemini` 모드에서는 실제 LLM이 생성한 시나리오 집합만으로 `schemaValidity`와 `hallucinationRate`를 집계해 정적 프리셋이 실패율을 희석하지 않도록 한다.

---

### 8. 문서(`docs/specs`, `docs/`)와 구현의 불일치
**확인된 사실 (일치 확인 항목)**:
- `docs/specs/dsl-spec.md`: `ArchSpec`/`ArchPatch` 구조, 9종 노드, 5종 티어, `replicas 1..20`, `mq.meta` 상수 주입, 7대 불변식, Self-Correction 1+2회 모두 `shared/dsl/`과 일치.
- `docs/specs/simulator-math.md`: `peakTps`, 유효 용량 효율 계수(`0.03 * min(r-1, 10)`), 위상 전파, 캐시 스탬피드 바이패스, M/M/1 지연 및 `ln(20)` p95, 비동기 백로그, 가용성, SPOF, 월 비용, 회귀 가드 수식 모두 `shared/simulator/`와 일치(단, F-09 부동소수점 경계 제외).
- `docs/specs/mcp-harness-eval-spec.md`: MCP 3개 버전(`2026-07-28`, `2025-11-25`, `2025-06-18`) 및 Tool 4개, Harness 상태 머신 9개 상태 및 256-bit SHA-256 1회용 토큰, Eval 골든 28건 및 4대 게이트 수치 모두 구현과 일치.

#### F-07 (`medium`) — GitHub Actions 워크플로우에 `/api/eval` 리포트 업로드 단계 부재
- **위치**: `.github/workflows/offline-eval.yml:1-102`, `web/src/components/EvalTrustPanel.tsx:119-121`
- **확인된 사실**: `EvalTrustPanel.tsx:120`은 "GitHub Actions 오프라인 평가 또는 Live Gemini 평가를 실행하고 `/api/eval`로 전송하면 이곳에 4대 품질 게이트가 표시됩니다"라고 안내하고, `worker/routes/eval.ts`도 `POST /api/eval`(`EVAL_INGEST_TOKEN` Bearer)을 구현했으나, `.github/workflows/offline-eval.yml`은 아티팩트 업로드만 수행하고 `/api/eval` 전송 단계가 없다.
- **추정/리스크**: 배포 후 CI가 매번 통과해도 UI 「AI 신뢰·Eval」 탭은 수동으로 `POST /api/eval`을 호출하기 전까지 계속 빈 상태(`latest: null`)로 남는다.
- **권장 수정**: `.github/workflows/offline-eval.yml`에 `EVAL_INGEST_TOKEN`과 `ARCHSIM_API_URL` 시크릿/변수가 설정된 경우에만 `curl --fail`로 `POST /api/eval`에 리포트를 업로드하는 선택 단계를 추가한다.

#### F-13 (`low`) — 보조 문서 최신화 및 명칭 불일치
- **위치**: `docs/HANDOFF.md:2-3`, `mcp/client-configs.md:9`, `web/src/components/McpModal.tsx:32`, `docs/dev-log/wt-b.md:43`
- **확인된 사실**:
  1. `docs/HANDOFF.md:2-3`이 "Wave 1 병렬 진행 중 / 다음: WT-A → WT-B → WT-C 머지"로 남아 있으나 실제 `main`에는 3개 워크트리가 모두 머지되어 있다.
  2. `mcp/client-configs.md:9`는 Claude Code/Cursor 설정 키로 `archsim`을 안내하는 반면, `web/src/components/McpModal.tsx:32,37`은 `archsim-studio`를 사용한다.
  3. `docs/dev-log/wt-b.md:43`은 `shared/dsl/patch.ts` 52행 `if (replicas)` 보완을 언급하지만, 현재 `shared/dsl/patch.ts:51`은 이미 `if (replicas !== undefined)`로 수정되어 있다.
- **권장 수정**: 배포 단계에서 `docs/HANDOFF.md` 상태를 갱신하고, `mcp/client-configs.md`와 `McpModal.tsx`의 서버 이름을 `archsim` 또는 `archsim-studio` 중 하나로 통일한다.
