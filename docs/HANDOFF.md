# HANDOFF (2026-12-28)

## 상태
Wave 0~2와 디자인 개편까지 `main`에 머지하고 배포했다(PR 1~8). 라이브: https://archsim-studio.hoy9209.workers.dev · MCP: `/mcp`

| 영역 | 결과 | 상세 |
|---|---|---|
| WT-A `claude` | Worker API, MCP 도구 4개, HITL Harness, 시드 스크립트 | [wt-a](dev-log/wt-a.md) |
| WT-B `antigravity` | 캔버스 UI, 아이패드 터치 대응, 승인 카드 | [wt-b](dev-log/wt-b.md) |
| WT-C `antigravity` | 골든 28건, 게이트, 운영 프롬프트를 쓰는 live 경로 | [wt-c](dev-log/wt-c.md) |
| 교차 감사 `antigravity` | Critical 0, High 2, Medium 5, Low 6 | [cross-audit](dev-log/cross-audit.md) |
| UX 개편 `antigravity` | 3단계 반응형, 드래그 빈 화면 수정, 배율별 카드 | [ux-overhaul](dev-log/ux-overhaul.md) |
| 캔버스 깜빡임 수정 | 드래그 중 노드 숨김·엣지 재마운트 0회 | [canvas-flicker](dev-log/canvas-flicker.md) |
| 설계도 UX 개편 | 질문 버튼, 메뉴, 바텀시트, 직접 편집, 공유 링크, KRR Pulse 상시 노출 | [blueprint-ux](dev-log/blueprint-ux.md) |
| 디자인 개편과 대문 | 대문 `/`, 스튜디오 `/studio`, 역할별 다섯 칸, 메뉴 줄과 고정 패널 | [design-landing](dev-log/design-landing.md) |

- 에이전트 폴백 없음. `codex`는 미설치라 WT-C를 `antigravity`가 맡았다.
- 최종 검증(2026-12-28): typecheck, vitest 223, build, pytest 24, offline-mock 게이트 28/28 통과. `ci`, `Offline Eval`, `deploy` 워크플로도 성공.
- 라이브 확인: health, MCP initialize·tools/list·tools/call, D1 기록, 교차 출처 차단, 키 부재 시 503·FAILED_SAFE, 브라우저 Kill 동작.
- 실제 AI 확인(2026-12-23): `/api/generate` 성공, 하네스 `AWAITING_APPROVAL` → 승인 → `VERIFIED`(가용성 99.49% → 99.99%, SPOF 1 → 0), 승인 토큰 재사용 409.
- 새 화면에서 실제 AI 확인(2026-12-24): AI 자동 개선을 승인해 `VERIFIED`(가용성 99.49% → 99.98%, SPOF 1 → 0). 개선안이 나오기까지 56초 걸렸고, 바로 전 시도는 60초 안에 나오지 않았다.
- 시드 표본(`setup-ai` 로그, 2026-12-23 2회): 4건 모두 `통과`, 유사도 0.715~0.858.
- AI 응답 지연 해결(2026-12-28): `gemini-helium`이 60초를 넘겨 말로 그리기와 AI 자동 개선이 5번 모두 실패했다. 이제 기본 모델이 15초 안에 답하지 않거나 5xx, 429면 `gemini-3.5-flash-lite`(무료)로 넘긴다. 대기 시간이 25초이던 첫 배포에서 말로 그리기 2건이 30초, 32초에 성공했고, AI 자동 개선도 29초에 제안이 나와 승인 뒤 `VERIFIED`가 됐다. 예비 모델로 넘어가면 Worker 로그에 `gemini_fallback`이 남는다.

## 알려진 문제
- 화면의 AI 평가 결과는 비어 있다. 저장소 시크릿 `EVAL_INGEST_TOKEN`이 없어 `Offline Eval`이 업로드를 건너뛴다(`/api/eval`의 `latest`가 `null`).

## 감사 후속
- 수정: F-01~F-10(F-10의 토큰 만료 시간 제외), F-11의 Eval 게이트·지연 임계값, F-12의 PATCH_ERROR·보안 헤더.
- 보류: 승인 토큰 만료 시간(스펙에 없음), F-11의 `ZodError` 변환·슬라이더 범위 중복, F-12의 EvalReport strict화, F-13 중 보조 문서.

## 미검증
- `Offline Eval` 수동 실행의 `Live Gemini Eval` 작업이 실패했다(`591df2a`). 생성 10건이 모두 결과 없이 `SCHEMA_ERROR`가 됐고 5분 2초에 끝나, 일괄 제한 300초 초과로 추정하고 1200초로 늘렸다. 2026-12-28까지 다시 실행하지 않았다. Gemini 503은 간헐적으로 발생하며 `worker/gemini.ts`는 5xx만 최대 2회 재시도한다.
- 예비 모델이 만든 구조의 품질. 라이브 2건이 구조 규칙을 통과한 것만 확인했다.
- 0.65 임계값은 라이브 생성 3건과 하네스 3건, 시드 표본 4건으로만 확인했다.
- 실제 iPhone, iPad Safari에서의 드래그와 새 화면.
- Workers Free CPU 한도에서 최대 크기(40노드) MCP 시뮬레이션.

## 브랜치
- `main`에 모두 들어가 지워도 되는 브랜치: `chore/ai-harness-upgrade`, `feat/design-landing`, `hoy/project-thread-on53iy`, `hoy/project-thread-p0kvoc`.
- `hoy/project-thread-q42yvm`은 머지하지 않은 디자인 시안(`docs/design/reference*.html`)만 있다. 구현은 `feat/design-landing`으로 끝났다.

## 리소스와 배포
- D1 `archsim-db`, KV `ARCHSIM_CACHE`, Vectorize `archsim-patterns`(768, cosine). ID는 `wrangler.jsonc`.
- 첫 배포는 `wrangler` 로그아웃으로 Cloudflare API를 사용했다. 마이그레이션 SQL도 API로 적용해 `d1_migrations` 기록이 없다. `0001_init.sql`은 `IF NOT EXISTS`라 `wrangler d1 migrations apply`를 다시 실행해도 안전하다.
- 자동 배포: `main` 푸시마다 `.github/workflows/deploy.yml`이 배포한다(동작 확인). GitHub 시크릿 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`가 있어야 배포하고, 없으면 건너뛰고 성공 처리한다.
- 수동 배포: `npx wrangler login` 후 `npm run deploy`.

## 공개 전환
- 2026-12-23 전체 파일·git 히스토리 스캔 결과 시크릿 유출 0건. Public 전환 완료.
- Rate Limit은 라이브에서 동작을 확인했다. Cloudflare의 근사 제한이라 동시 요청은 한도(IP당 60초 20회)를 넘을 수 있다.

## AI 기능 켜기 (완료, 재설정 시 참고)
브라우저만으로: 저장소 시크릿 `GEMINI_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`를 등록하고 Actions에서 `setup-ai`를 실행한다. 시드 로그의 표본 4건이 `통과`인지 본다.

로컬에서:
1. `npx wrangler secret put GEMINI_API_KEY`
2. `GEMINI_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`를 환경변수로 두고 `npm run seed:vectorize`. 표본 유사도 4건이 모두 `통과`인지 확인한다.
3. 선택: Worker와 GitHub Actions에 같은 `EVAL_INGEST_TOKEN`을 등록하면 Eval 결과가 UI에 표시된다(2026-12-28 현재 미등록).
