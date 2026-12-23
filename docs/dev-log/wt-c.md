# WT-C Dev Log (`feat/python-evals`)

## 1. 구현 요약
- **`evals/pyproject.toml` · `evals/uv.lock`**
  - `requires-python >= 3.11`, 런타임 외부 의존성 0개(Python 표준 라이브러리 전용), dev 의존성 `pytest`만 선언.
  - `[tool.uv] package = false`로 빌드 백엔드 오버헤드 없이 `uv run --python 3.12 --project evals` 및 `--frozen` 실행을 보장.
- **`evals/bridge.py`**
  - `node node_modules/tsx/dist/cli.mjs shared/cli.ts`에 JSON 요청 배열을 UTF-8(BOM 없음)로 한 번에 배치 전송하고 응답 배열을 검증하는 단일 브리지.
  - 기본 30초 타임아웃, 실행 파일 누락·비정상 종료·비JSON 응답·응답 길이 불일치 시 `BridgeError` 발생.
- **`evals/golden_scenarios.json` (정확히 28건)**
  - **진단 10건 (`GS-01`~`GS-10`)**: 7개 진단 코드 전부 포함 (`HEALTHY`, `SPOF`, `SATURATION`, `STAMPEDE_RISK`, `QUEUE_BACKLOG`, `SYNC_OUTAGE`, `HIGH_LATENCY`). 기대값은 `docs/specs/simulator-math.md`와 `shared/simulator/catalog.ts`의 수식으로 직접 계산해 정의(예: `GS-10` 36만 DAU `url-shortener`에서 `redirect-api` ρ=375/388≈0.9665, p95≈737ms ≥ 500ms로 순수 `HIGH_LATENCY`).
  - **7대 불변식 차단 7건 (`GS-11`~`GS-17`)**: `DUP_ID`, `DANGLING_EDGE`, `NO_CLIENT_ENTRY`(독립 inline spec), `ISOLATED_NODE`, `SYNC_CYCLE`, `FORBIDDEN_DIRECT_LINK`, `MQ_MODE_MISMATCH`.
  - **환각 시도 차단 4건 (`GS-18`~`GS-21`)**: 노드 수치 필드 주입(`latencyMs`, `capacityTps`), 알 수 없는 노드 타입(`graphql_mesh`), 위조된 MQ `drilldownUrl`, 루트 KPI 수치 필드 주입(`p95Ms`, `availability`, `monthlyUsd`).
  - **회귀/스키마 패치 차단 4건 (`GS-22`~`GS-25`)**: `AVAILABILITY_DROP`, 순수 `P95_REGRESSION`, `SPOF_INCREASE`, 패치 스키마 수치 주입(`SCHEMA_ERROR`).
  - **정상 패치 통과 3건 (`GS-26`~`GS-28`)**: 단일 DB 이중화(`improved`), 포화 API 스케일 아웃(`improved`), MQ 엔진 전환(`neutral`).
- **`evals/deterministic.py`**
  - `EVAL_GATES` 단일 상수(`schemaValidity >= 0.90`, `diagnosisAccuracy >= 0.85`, `hallucinationRate <= 0.05`, `guardrailPassRate >= 0.95`).
  - 4개 지표의 분자·분모 정의를 docstring에 명시.
  - 의도적으로 결함·환각을 주입한 네거티브 시나리오(`expected.valid == False`)는 `guardrailPassRate`에서만 차단 여부를 측정하며 `hallucinationRate` 분모·분자에 섞지 않음.
  - `detect_hallucination()`은 Python에 스키마를 복제하지 않고 `shared/cli.ts`의 `json_schema` 응답과 `validate` 결과를 직접 사용해 스펙 외 필드, 미등록 노드 타입, 위조 상수 URL, 존재하지 않는 노드 참조(`DANGLING_EDGE`)를 판별.
- **`evals/llm_judge.py`**
  - 표준 라이브러리 `urllib.request` 기반 Gemini REST API 클라이언트(`POST /v1beta/models/{model}:generateContent`).
  - 공식 Gemini API 문서(2026-12 기준)로 현재 무료 티어 범용 모델 `gemini-4-hydrogen` 확인(`gemini-2.5-flash`, `gemini-3.5-flash`는 deprecated). `GEMINI_MODEL` 환경변수로 재정의 가능.
  - `GEMINI_API_KEY`는 `x-goog-api-key` 헤더로만 전송하며 URL·로그·오류 메시지에 노출하지 않음.
  - HTTP 429, 네트워크 오류, 깨진 JSON, `[0, 1]` 범위 밖 점수 등은 통과가 아니라 실패로 처리. 키가 없으면 `offline-mock`으로 동작하며 `judgeScore`는 `null`.
- **`evals/export_report.py`**
  - `--mode {auto,offline-mock,live-gemini}`, `--output`, `--scenarios`, `--model` 지원.
  - `shared/api/contracts.ts`의 `EvalReportSchema` 형식 JSON을 생성하고 `shared/cli.ts`의 `check_eval_report`로 자체 검증.
  - 게이트 미달 또는 `live-gemini` 오류 시 실패 리포트를 기록한 뒤 종료 코드 `1` 반환. `offline-mock` 출력에는 실제 LLM 품질 측정이 아님을 명시.
- **`evals/tests/test_archsim_eval.py`**
  - 네트워크 호출 없이 19개 테스트로 28건 골든 회귀, 4개 지표·경계값·나쁜 입력 게이트 실패, 환각/스키마 오류 분리, Gemini REST 심사기 모킹(정상·thought 파트 필터링·429·깨진 JSON·범위 이탈·키 미노출), 리포트 스키마 검증 및 CLI 종료 코드를 검증.
- **`.github/workflows/offline-eval.yml`**
  - `push`/`pull_request` (`main`) 및 `workflow_dispatch`, 최소 권한 `permissions: contents: read`.
  - Node 22(`.node-version`, `npm ci`) + Python 3.12(`uv --frozen`), `pytest`, `export_report.py --mode offline-mock` 게이트, 리포트 아티팩트 업로드. 시크릿 없이 통과.
  - `live-gemini-eval` 잡은 `workflow_dispatch`에서 `GEMINI_API_KEY` 시크릿이 설정된 경우에만 실행.

## 2. 주요 설계 결정
1. **Gemini 무료 티어 기본 모델 `gemini-4-hydrogen` 채택**
   - Gemini API 공식 문서(`pricing.md`, `latest-model.md`) 확인 결과 `gemini-2.5-flash`와 `gemini-3.5-flash`는 deprecated 상태이며, 현재 Free Tier 지원 기본 범용 모델은 `gemini-4-hydrogen`(고처리량 대안 `gemini-3.5-flash-lite`)임. `GEMINI_MODEL` 환경변수로 교체 가능하게 구성.
2. **환각 탐지 SSOT 유지 (`shared/cli.ts` `json_schema` 활용)**
   - Python에 허용 필드나 노드 타입 목록을 하드코딩하지 않고, 배치 시작 시 `{"op": "json_schema"}`로 Zod 4가 생성한 JSON Schema를 받아와 후보 출력의 스펙 외 키·미등록 노드 타입·위조 상수 URL·존재하지 않는 노드 참조를 검사.
3. **지표 분모 분리**
   - `schemaValidity`·`hallucinationRate` 분모 = 정상 스펙 기대 시나리오 17건(`GS-01`~`GS-10`, `GS-22`~`GS-28`).
   - `diagnosisAccuracy` 분모 = 기대 진단 코드가 명시된 10건(`GS-01`~`GS-10`).
   - `guardrailPassRate` 분모 = 네거티브 스펙 11건(`GS-11`~`GS-21`) + 패치 검증 7건(`GS-22`~`GS-28`) = 18건. 1건만 실패해도 17/18 = 94.44% < 95%로 게이트가 즉시 실패하도록 민감도 확보.
4. **불일치 점검 결과**
   - 28건 모두 사양 수식으로 도출한 기대값과 `shared/dsl`·`shared/simulator` 실제 출력이 일치했으며 구현 버그 불일치는 발견되지 않음.

## 3. 검증 결과
- `uv run --python 3.12 --project evals --frozen pytest evals/tests -q`: **19 passed** (오프라인, 네트워크 0회)
- `uv run --python 3.12 --project evals --frozen python evals/export_report.py --mode offline-mock`: **PASSED** (`total=28`, `schemaValidity=1.0`, `diagnosisAccuracy=1.0`, `hallucinationRate=0.0`, `guardrailPassRate=1.0`, `judgeScore=null`, `failures=[]`, `check_eval_report` 통과, exit code 0)
- `npm run typecheck`: **PASS** (exit code 0)
- `npm run test`: **40 passed** (`shared/dsl/dsl.test.ts` 21, `shared/simulator/simulator.test.ts` 19)
- `npm run build`: **PASS** (`dist/` 빌드 성공)

## 4. 알려진 한계 및 코디네이터 요청
- **알려진 한계**:
  - `offline-mock` 모드는 결정론적 DSL·시뮬레이터·가드레일 회귀 검증이며 실제 LLM 생성 품질을 측정하지 않음(`judgeScore: null`). 실제 LLM 평가는 `GEMINI_API_KEY`가 설정된 환경 또는 `workflow_dispatch`의 `live-gemini-eval` 잡에서 수행해야 함.
  - 현재 환경에는 `GEMINI_API_KEY`가 없어 실제 네트워크 `live-gemini` 호출은 실행하지 않았으며, HTTP 429·깨진 JSON·정상 응답·헤더 인증 경로는 오프라인 모킹 테스트로 검증함.
- **코디네이터 요청**:
  - 없음(`shared/`, `package.json`, 루트 설정 변경 없이 완료).

---

## 5. 교차 감사 후속 수정 (F-02, F-07, F-11, pytest 최적화)

### 수정 내역
1. **F-02 (`evals/generate_bridge.ts`, `evals/bridge.py`, `evals/llm_judge.py`, `evals/deterministic.py`, `evals/export_report.py`)**
   - `evals/generate_bridge.ts` 추가 (`tsx` 실행): `worker/gemini.ts`(`GEMINI.generationModel = 'gemini-helium'`, Interactions API `api-revision: 2026-05-20`, `thinking_level: 'low'`, `max_output_tokens: 16384`), `worker/prompts.ts`(`generateSpec`, `GENERATE_SYSTEM`, `ALLOWED_LINKS`), `worker/model-schema.ts`(`toModelSchema`), `shared/dsl`(`withSelfCorrection`, `parseArchitecture`), `scripts/patterns.ts`(`PATTERNS`)를 직접 import해 호출. `worker/`는 수정하지 않음.
   - **CI RAG 차이 명시**: CI 환경에서는 Cloudflare Vectorize를 조회할 수 없으므로 `scripts/patterns.ts` 전체 패턴 말뭉치(25건)를 고정 근거(`evidenceSource: 'static-patterns'`)로 주입하며, 이 차이를 `export_report.py` 요약 출력과 본 dev-log에 명시함.
   - **심사 모델 분리**: 생성 모델은 운영(`worker/gemini.ts`의 `gemini-helium`)을 그대로 따르고, 심사 모델은 별도 상수 `DEFAULT_JUDGE_MODEL = "gemini-4-hydrogen"`(`GEMINI_JUDGE_MODEL` 환경변수로 재정의 가능)로 분리해 자기 심사 편향을 방지.
   - **live-gemini 분모 분리**: `live-gemini` 모드에서는 실제 LLM이 생성한 시나리오 집합(`candidate_scope_ids`, 10건)만으로 `schemaValidity`와 `hallucinationRate`를 집계해 정적 패치 가드레일 프리셋(`GS-22`~`GS-28`)이 실패율을 희석하지 않도록 수정.
   - **비밀값 격리**: `GEMINI_API_KEY`는 자식 프로세스 환경변수로만 전달(`call_generate_bridge`)하고 stdin·CLI 인자·로그·오류 메시지에 절대 출력하지 않으며, 오류 문자열에서도 자동 마스킹.
2. **F-11 (`evals/generate_bridge.ts`, `evals/bridge.py`, `evals/deterministic.py`, `evals/export_report.py`)**
   - `evals/deterministic.py`에서 중복 정의되었던 `EVAL_GATES` 딕셔너리를 제거하고, `evals/generate_bridge.ts` `{ op: 'meta' }`가 `shared/api/contracts.ts`의 `EVAL_GATES`를 직접 반환하도록 단일화(`load_bridge_meta` / `load_eval_gates`, 프로세스 내 `lru_cache`).
3. **F-07 (`.github/workflows/offline-eval.yml`)**
   - `offline-eval` 잡에 `if: github.event_name == 'push' && github.ref == 'refs/heads/main'` 조건의 선택적 업로드 단계를 추가.
   - 대상: `https://archsim-studio.hoy9209.workers.dev/api/eval`, `Authorization: Bearer ${EVAL_INGEST_TOKEN}`, `Content-Type: application/json`.
   - `EVAL_INGEST_TOKEN` 시크릿이 미설정이면 건너뛰고 종료 코드 `0`으로 성공 처리. PR(`pull_request`)에서는 해당 단계가 실행되지 않으며 시크릿을 참조하지 않음.
4. **pytest 실행 시간 단축 (`evals/tests/test_archsim_eval.py`)**
   - 테스트를 하나도 빼지 않고 오히려 회귀 테스트 4건을 추가(19 → 23 tests)하면서, 모듈 스코프 fixture(`generate_bridge_bootstrap`, `cached_bridge`, `golden_result`)로 `evals/generate_bridge.ts`와 `shared/cli.ts` 배치 호출을 묶고 결과를 공유해 단독 실행 시간을 **~25~37s → 6.76s**로 단축.

### 후속 검증 결과
- `uv run --python 3.12 --project evals --frozen pytest evals/tests -q`: **23 passed in 6.76s** (F-02/F-07/F-11 회귀 테스트 포함, 오프라인)
- `uv run --python 3.12 --project evals --frozen python evals/export_report.py --mode offline-mock`: **PASSED** (`total=28`, `schemaValidity=100%`, `diagnosisAccuracy=100%`, `hallucinationRate=0%`, `guardrailPassRate=100%`, `judgeScore=null`, `check_eval_report` 통과, exit code 0)
- `evals/generate_bridge.ts` TypeScript 엄격 검사: **0 diagnostics**
- `npm run typecheck`, `npm run test` (8 files, 112 passed), `npm run build`: **모두 동시 실행 통과**

