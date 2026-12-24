# WT-A: Worker API, MCP, Harness

## 구현
- `worker/`: Hono 앱, 라우트 4종, D1 저장소, L1/L2 캐시, Gemini REST, RAG. 오류는 `ApiFailure` → `ApiErrorSchema` 한 경로로 통일했다.
- `harness/`: I/O를 주입받는 상태 머신. 전이 표(`TRANSITIONS`)에 없는 이동은 예외다.
- `mcp/`: stateless Streamable HTTP, Tool 4개, 클라이언트 연결 예시.
- `scripts/`: 패턴 25건과 Vectorize 시드. 시드 후 표본 질의 4건의 유사도를 0.65와 비교해 출력한다.

## 결정
- **MCP 버전**: 현행 스펙 `2026-07-28`은 `initialize`와 `ping`을 없애고 `server/discover`와 요청별 `_meta`·헤더 검증을 요구한다. 과제의 `initialize` 방식(`2025-11-25`, `2025-06-18`)과 함께 지원한다. `2025-03-26`은 배치 지원이 필수라 제외했다.
- **Gemini**: 생성 `gemini-helium`, 임베딩 `gemini-embedding-2`(768차원). 2026-12-23 공식 가격표에서 무료 티어를 확인했다. `generateContent`가 레거시로 분류돼 Interactions API를 쓰고 `store: false`로 보낸다. 상수는 `worker/gemini.ts`의 `GEMINI`.
- **LLM용 스키마**: 복잡한 union은 상류가 거부할 수 있어 shared Zod에서 평탄화한 스키마를 파생한다(`worker/model-schema.ts`). 엄격한 검증은 항상 shared가 한다.
- **회귀 패치**: 제안 단계에서 버리지 않고 예상 Delta로 보여준다. 승인하면 가드가 롤백한다.
- **토큰**: 256-bit 난수. 소비된 토큰의 해시를 `run_json` 내부 필드에 남겨 재사용(409)과 발급된 적 없는 토큰(401)을 구분한다. 이 필드는 응답에 나오지 않는다.
- **429**: 캐시를 먼저 조회하므로 Gemini 429는 MISS에서만 난다. 그때 캐시를 한 번 더 확인하고 없으면 429.
- **키 없음**: generate는 503, harness는 `FAILED_SAFE`(HEALTHY 진단은 키 없이 동작).
- **본문 64KB 초과**: `/api`는 계약의 `INVALID_REQUEST`에 맞춰 400, `/mcp`는 413.
- **평가 업로드**: CI 재시도가 안전하도록 같은 id는 덮어쓴다.
- **MCP Origin**: https 운영 도메인과 localhost만 허용하고, Origin이 없는 서버·CLI 클라이언트는 통과시킨다.

## 검증 (Node 22.24.0)
- `npm run typecheck` 통과, `npm run test` 6개 파일 95건 통과, `npm run build` 통과.
- `wrangler deploy --dry-run --outdir .wrangler/dry` 통과(gzip 153 KiB). 번들에 `node:` import 없음.
- `wrangler dev --local` + 마이그레이션: health 200, `/mcp` tools/list와 server/discover 200, GET 405, 허용하지 않은 Origin 403, 스냅샷 저장·조회 결과 일치.
- 로컬 D1에서 같은 토큰으로 동시 승인 4건: 200 1건, 409 3건. 확인 후 프로세스를 종료했다.
- 키 없이 시드 실행: 누락된 변수 이름을 출력하고 종료 코드 1.

## 알려진 한계
- API 키가 없어 **실제 Gemini 호출과 Vectorize 조회·시드는 실행하지 못했다**. 요청 형식은 공식 문서를 따랐고 테스트는 모킹이다.
- 0.65 임계값이 `gemini-embedding-2`의 점수 분포에 맞는지 미확인이다. 시드 출력에 `미달`이 있으면 정상 요청도 근거 부족으로 닫힌다.
- `workers.dev`에서 Cache API(L1)가 실제로 적중하는지는 배포 후 확인이 필요하다. 적중하지 않아도 KV(L2)로 동작한다.
- Workers Free CPU 한도에서 40노드 시뮬레이션 시간은 측정하지 않았다.
- 승인 직후 Worker가 중단되면 실행이 `APPLYING_AND_RESIMULATING`에 남는다. 원본은 안전하며 새 실행이 필요하다.

## 코디네이터 요청
1. 실제 D1·KV ID를 `wrangler.jsonc`에 반영하고 원격 마이그레이션을 적용한다.
2. `archsim-patterns` 인덱스(768, cosine)를 만들고 `npm run seed:vectorize`를 실행해 유사도 4건이 모두 `통과`인지 본다.
3. `GEMINI_API_KEY`, `EVAL_INGEST_TOKEN`을 Workers Secret으로 등록하고 `/api/generate`를 실제로 한 번 호출한다.
4. `docs/specs/mcp-harness-eval-spec.md`에 MCP 지원 버전 3개를 적는다.

## 교차 감사 후속 수정
| 항목 | 수정 |
|---|---|
| F-01 | `/api` 쓰기 요청은 `application/json`과 같은 출처 또는 localhost Origin만 받는다. Origin이 없으면 통과한다. |
| F-03 | 원본 시뮬레이션을 요청당 1회만 계산해 진단과 패치 비교에 재사용한다. `tools/call`은 `mcp:<ip>` 키로 분당 20회 제한한다(`/api`는 `api:<ip>`). |
| F-05 | 토큰 소비, 상태, `run_json`, 단계 로그를 조건부 `db.batch` 하나로 처리한다. 거절은 이 한 번으로 끝난다. |
| F-06 | `http` 운영 Origin을 거부한다. 허용된 Origin에만 preflight 204와 CORS 헤더를 준다. |
| F-08 | 임베딩·Vectorize 장애는 503(한도 초과는 429)이다. 캐시는 읽을 때 유사도와 불변식을 재검증하고 실패하면 MISS로 처리한다. |
| F-10 | 위조 토큰은 401, harness 응답은 모두 `no-store`다. |
| F-12 | 패치 적용 실패는 `isError: true`다. Worker 응답에 `secureHeaders` 기본값을 적용했다. |

- 결정: 계약에 403·415용 오류 코드가 없어 F-01 거부는 `400 INVALID_REQUEST`로 응답한다. MCP 한도 초과는 HTTP 429와 JSON-RPC 코드 `429`(스펙 예약 범위 밖)다.
- 검증: typecheck, 테스트 9개 파일 123건, build 통과. 로컬 D1에서 승인·거절을 각각 동시 4건 보내 200 1건, 409 3건, 단계 로그 1건을 확인했다. `tools/call` 25회 중 5회가 429였다.
- 남은 한계: Workers 런타임의 CPU 시간은 측정하지 않았다. 중복 계산은 없앴지만 40노드 요청이 10ms 안에 끝나는지는 배포 후 확인이 필요하다.
- 남은 한계: 승인 소비 뒤 재시뮬레이션 중에 Worker가 중단되면 실행이 `APPLYING_AND_RESIMULATING`에 남는다. 이제 상태와 로그는 일치한다.
- 코디네이터 요청: `/api/eval` 업로드(F-07)는 `Content-Type: application/json`이 필요하다. 정적 자산은 Worker를 거치지 않아 보안 헤더가 붙지 않으므로 `web/public/_headers`가 필요하다(WT-B).

## 한도 초과 안내 (2026-12-24)
- AI 자동 개선 중 Gemini 429가 나면 `패치 생성기를 사용할 수 없습니다` 대신 무료 한도 초과라고 알리고 나중에 다시 시도하라고 안내한다. 하네스는 Gemini를 모르므로 Worker가 `QuotaExceededError`로 바꿔 던진다. 다른 오류의 문구와 안전 중단 동작은 그대로다.
