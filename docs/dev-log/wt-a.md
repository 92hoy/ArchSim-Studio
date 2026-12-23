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
- **토큰 형식**: `<attempt>.<256-bit 난수>`. 접두어로 이전 시도의 토큰 재사용(409)과 틀린 토큰(401)을 구분한다.
- **429**: 캐시를 먼저 조회하므로 Gemini 429는 MISS에서만 난다. 그때 캐시를 한 번 더 확인하고 없으면 429.
- **키 없음**: generate는 503, harness는 `FAILED_SAFE`(HEALTHY 진단은 키 없이 동작).
- **본문 64KB 초과**: `/api`는 계약의 `INVALID_REQUEST`에 맞춰 400, `/mcp`는 413.
- **평가 업로드**: CI 재시도가 안전하도록 같은 id는 덮어쓴다.
- **Origin**: 운영 도메인과 localhost만 허용하고, Origin이 없는 서버·CLI 클라이언트는 통과시킨다.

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
- `/mcp`에는 RATE_LIMITER를 적용하지 않았다(LLM 호출과 쓰기가 없음).

## 코디네이터 요청
1. 실제 D1·KV ID를 `wrangler.jsonc`에 반영하고 원격 마이그레이션을 적용한다.
2. `archsim-patterns` 인덱스(768, cosine)를 만들고 `npm run seed:vectorize`를 실행해 유사도 4건이 모두 `통과`인지 본다.
3. `GEMINI_API_KEY`, `EVAL_INGEST_TOKEN`을 Workers Secret으로 등록하고 `/api/generate`를 실제로 한 번 호출한다.
4. `docs/specs/mcp-harness-eval-spec.md`에 MCP 지원 버전 3개를 적는다.
