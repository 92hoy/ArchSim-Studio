# WT-B Dev Log — React Flow 캔버스 UI (`feat/canvas-ui`)

## 1. 구현 요약
`web/`에 ArchSim Studio의 한국어 다크 테마 반응형 UI를 구현했습니다. 모든 스키마·수치 계산·진단·패치 검증은 `@shared/dsl`, `@shared/simulator`, `@shared/api/contracts` 단일 SSOT만 사용하며 UI에 별도 수식이나 스키마를 복제하지 않았습니다.

### 주요 모듈
- `web/src/lib/layout.ts`: `@dagrejs/dagre` v3 좌→우(`rankdir: 'LR'`) 자동 레이아웃 및 `@xyflow/react` v13 노드/엣지 변환. 9종 노드 타입별 아이콘·시맨틱 색상 매핑, `sync` 실선 / `async` 점선 애니메이션 / 크리티컬 패스 강조 / 단절 엣지 표시.
- `web/src/lib/api.ts`: `contracts.ts` Zod 스키마(`GenerateResponseSchema`, `HarnessActionResponseSchema`, `SnapshotSchema`, `SnapshotListResponseSchema`, `EvalResponseSchema`, `ApiErrorSchema`)로 모든 응답을 파싱. 503(`LLM_UNAVAILABLE`), 429(`RATE_LIMITED`), 422(`VALIDATION_FAILED`, `INSUFFICIENT_EVIDENCE`), 401/404/409, 네트워크 오프라인 오류를 한국어로 구분 안내.
- `web/src/lib/format.ts`: DAU 로그 스케일 슬라이더 변환(1천~1억), TPS/ms/USD/가용성/한국어 상태 라벨 포매터(시뮬레이션 수식 없음).
- `web/src/components/ArchNodeCard.tsx`, `ArchCanvas.tsx`, `NodeTypeIcon.tsx`: 9종 커스텀 노드(`client`, `cdn`, `lb`, `api`, `cache`, `mq`, `worker`, `db`, `storage`), 티어×레플리카, 포화도 바, `SPOF` 배지, 원클릭 `Kill`/`복구` 버튼, 색 외 텍스트+아이콘 상태 구분(`중단됨 (Kill)`, `연쇄 다운`, `과부하`, `크리티컬`).
- `web/src/components/KpiHud.tsx`: 가용성, p95, Peak TPS, 최대 포화도(병목 노드 클릭 선택), SPOF 수(클릭 선택), 예상 월 비용, 비동기 지연·적체 실시간 HUD.
- `web/src/components/ControlPanel.tsx`: 프리셋 3종(`commerce-500k`, `realtime-chat`, `url-shortener`), 자연어 생성(`POST /api/generate`), DAU 로그 슬라이더(1천~1억)·피크 배수·캐시 히트율, 계산된 Peak TPS 표시, 실시간 `diagnose()` 목록.
- `web/src/components/InspectorPanel.tsx`: 선택 노드 상세 지표, `Kill`/`복구`, 티어·레플리카(1~20)·MQ 엔진 편집(`ArchPatchSchema` + `applyPatch` 검증 및 실패 이슈 표시), `mq` 노드의 `meta.drilldownUrl` 기반 KRR Pulse 새 탭 링크(`target="_blank" rel="noopener noreferrer"`).
- `web/src/components/HarnessPanel.tsx`: `POST /api/harness/start` → `run.steps` 상태 타임라인 → HITL 승인/거절 카드(패치 ops Diff, 제목·근거, RAG 출처·유사도, Delta 전/후 및 `regressions`). `approvalToken`은 React 메모리에만 보관하며 DOM 노출 및 Web Storage 저장을 금지. 재시도 시 새 `attempt`와 새 토큰으로 새 카드를 표시하며 `VERIFIED` 시 `resultSpec` 캔버스 자동 적용, `FAILED_SAFE` 시 `failureReason`과 원본 유지 안내.
- `web/src/components/EvalTrustPanel.tsx`: 「AI 신뢰·Eval」 탭(`GET /api/eval`). 4대 지표(`schemaValidity`, `diagnosisAccuracy`, `hallucinationRate`, `guardrailPassRate`)와 `EVAL_GATES` 비교, `mode === 'offline-mock'` 시 `"실제 LLM 품질 측정이 아님"` 명시 경고, `latest === null` 빈 상태, Fail-Closed·HITL·수치 환각 차단 원리 설명.
- `web/src/components/SnapshotModal.tsx`, `McpModal.tsx`: 스냅샷 저장/불러오기 모달과 Remote MCP 연결 모달(`${window.location.origin}/mcp`, Claude Code CLI 및 Cursor JSON 원클릭 복사, 4종 도구 목록).
- `web/src/App.tsx`, `web/src/index.css`, `web/index.html`: 데스크톱/아이패드 가로(`>=1024px`) 3단 레이아웃, 아이패드 세로(`768x1024`)·모바일(`390x844`) 5탭 전환 레이아웃 및 44px 터치 타깃, 키보드 포커스 링, 인라인 SVG 파비콘.

## 2. 주요 결정 및 라이브러리 확인 사항
- **`@xyflow/react` 13.1.0 API 확인**: v13에서 `OnNodesChange`는 `changes.applyTo(nodes)` 메서드를 제공하고 `ReactFlow`의 `colorMode` prop은 제거되어 CSS `color-scheme: dark` 기반으로 동작함을 설치된 타입(`node_modules/@xyflow/react/dist/index.d.ts`)과 `style.css`에서 확인하고 반영했습니다.
- **초기 `fitView` 및 좁은 뷰포트 배율**: `useNodesInitialized()` 완료 후 `requestAnimationFrame`으로 `fitView({ padding: 0.14 })`를 실행하고 `minZoom={0.15}`를 허용해 1024px·390px에서도 8노드 LR 그래프 전체가 잘림 없이 들어오도록 했습니다.
- **Harness 상태 보존**: 우측 탭을 `인스펙터`↔`AI 하네스`로 오가더라도 진행 중인 `run`과 메모리 내 `approvalToken`이 유실되지 않도록 `App`의 React state에 유지하고 프리셋 전환 시 초기화합니다.
- **Inspector `replicas` 0 입력 방어**: `shared/dsl/patch.ts`의 `if (replicas)` 분기가 `0`을 건너뛰는 특성을 확인하고, `InspectorPanel`에서 `ArchPatchSchema.safeParse`를 먼저 수행한 뒤 `applyPatch`를 호출해 `0`이나 `21+` 같은 범위 외 입력도 명확한 검증 이슈로 안내합니다.
- **모바일 KPI HUD**: 390px에서 2열 세로 그리드가 캔버스 높이를 과도하게 점유하던 문제를 헤드리스 Chrome 스크린샷 확인으로 발견하고, `< sm`에서 가로 스크롤 스트립(`overflow-x-auto`)으로 전환해 페이지 가로 넘침(`scrollWidth === 390`) 없이 캔버스 높이를 387px → 629.5px로 확보했습니다.

## 3. 검증 결과
- `npm run typecheck`: 통과 (`tsconfig.json`, `tsconfig.worker.json`, `tsconfig.web.json` 0 errors)
- `npm run test`: 통과 — 4개 테스트 파일, 51개 테스트 전부 통과
  - `shared/dsl/dsl.test.ts` (21)
  - `shared/simulator/simulator.test.ts` (19)
  - `web/src/__tests__/layout.test.tsx` (3): 3종 프리셋 LR 좌표, sync/async/크리티컬 엣지 스타일, Kill 시 연쇄 다운/단절 엣지
  - `web/src/__tests__/app.test.tsx` (8): Kill·복구 시 KPI 즉시 변화, Inspector `applyPatch` 편집 및 실패 이슈, KRR Pulse 링크 속성, HITL 거절 요청 본문·토큰 비노출/비저장·`FAILED_SAFE`, 재시도 새 토큰 카드·`VERIFIED` 캔버스 적용, 503/429/422 오류 구분 및 로컬 시뮬레이션 유지, Eval 빈 상태·`offline-mock` 경고, MCP 모달 URL
- `npm run build`: 통과 (`vite build`, `dist/index.html`, CSS 64.20 kB, JS 718.85 kB)
- **실제 브라우저 확인 (Headless Chrome + Vite Preview)**:
  - `1440x900` (데스크톱 3단): `scrollWidth 1440`, `overflowX: false`, 8노드 전체 표시, 콘솔 오류 0건
  - `1024x768` (아이패드 가로 3단): `scrollWidth 1024`, `overflowX: false`, 8노드 전체 표시, 콘솔 오류 0건
  - `768x1024` (아이패드 세로 탭): `scrollWidth 768`, `overflowX: false`, 8노드 전체 표시, 콘솔 오류 0건
  - `390x844` (모바일 탭): `scrollWidth 390`, `overflowX: false`, 캔버스 높이 629.5px, 8노드 전체 표시, 콘솔 오류 0건

## 4. 알려진 한계 및 코디네이터 참고 사항
- 현재 브랜치(`feat/canvas-ui`)의 `worker/index.ts`는 `/api/health`만 제공하는 스텁 상태이므로, `/api/generate`, `/api/harness/*`, `/api/snapshots`, `/api/eval`의 실제 백엔드 연동은 WT-A 머지 후 통합 검증이 필요합니다(UI 단위/통합 테스트에서는 `contracts.ts` 스키마 기반 응답으로 전 경로 검증 완료).
- Vite 프로덕션 번들 크기가 React Flow + Dagre 포함 718.85 kB(gzip 225.50 kB)로 500 kB 경고가 표시됩니다. 필요 시 코디네이터가 `vite.config.ts`에서 `manualChunks`/코드 분할을 설정하면 경고를 제거할 수 있습니다(루트 설정 수정 금지 규칙 준수를 위해 변경하지 않음).
- **코디네이터 요청**: 없음 (단, `shared/dsl/patch.ts` 52행 `if (replicas)`는 추후 `if (replicas !== undefined)`로 다듬으면 `replicas: 0`을 직접 넘기는 호출에서도 `applyPatch` 단독으로 차단할 수 있습니다. UI 측에서는 `ArchPatchSchema` 사전 검증으로 이미 처리 완료했습니다.)

## 5. 후속 수정 — 아이패드/모바일 초기 가독성·터치 영역·반응형 레이아웃 (`main` 머지 후)
- **원인**: 8노드 가로(`LR`) 그래프를 초기 `fitView`로 강제 축소하면서 `1024x768`에서 배율이 ~0.2x까지 떨어져 노드 폭 ~45px, 글자 판독 불가, Kill 버튼 터치 불가 문제가 발생했습니다.
- **수정 내용**:
  - `web/src/lib/layout.ts`: `chooseLayoutDirection(w, h)` 도입 — 좁거나 세로로 긴 캔버스(`w < 680` 또는 `h > w * 1.05`)는 `TB`(위→아래), 넓은 데스크톱 캔버스는 `LR`(좌→우)로 전환. `computeReadableViewport`로 초기 배율 하한(`READABLE_MIN_ZOOM = 1`)을 보장해 넘치는 영역은 팬으로 탐색하고, `"전체 보기"` 버튼 클릭 시 `minReadableZoom = 0.15`로 전체 그래프를 한눈에 볼 수 있게 유지.
  - `web/src/components/ArchNodeCard.tsx`: 노드 카드 폭 `248px`, 최소 텍스트 `12px`(제목 `14px`), Kill 버튼 `h-[46px] min-w-[58px]`, `TB`/`LR`에 따라 `Handle` 위치(`Top`/`Bottom` vs `Left`/`Right`) 동적 전환.
  - `web/src/components/ArchCanvas.tsx`: `ResizeObserver` + `resize`/`orientationchange` 감지로 캔버스 크기·화면 회전 변경 시 레이아웃 방향과 뷰포트를 자동 재계산. 캔버스 폭 `< 640px`에서 미니맵 숨김, 상단 툴바 `"자동 정렬"`·`"전체 보기"` 버튼 44px 터치 타깃 적용.
  - `web/src/components/KpiHud.tsx`, `web/src/App.tsx`: `1024px+`에서 KPI HUD를 7열 1줄 스트립(`81px` 높이)으로 축소하고, 1024px 좌우 패널 폭(`248px`/`304px`)과 우측 탭 한 줄 정렬을 조정해 캔버스 높이를 `531px → 627px`로 확보.
- **실제 브라우저(Headless Chrome + Vite Preview) 측정 결과** (콘솔 오류 0건, 실시간 리사이즈 `390x844 → 1440x900 → 1024x768` 방향 자동 전환 및 `"전체 보기"` `zoom: 0.371` 확인):

| 뷰포트 | 방향 | 초기 배율 | 캔버스 크기 | KPI 높이 | 미니맵 | 노드 실측 | Kill 버튼 실측 | 텍스트 실측 (최소/제목) | 가로 넘침 |
|---|---|---|---|---|---|---|---|---|---|
| `1440x900` | `LR` | `1.000` | `768×751` | `89px` | 표시 | `248×138px` | `58×46px` | `12.0px / 14.0px` | `false` (`1440/1440`) |
| `1024x768` | `TB` | `1.000` | `472×627` | `81px` | 숨김 | `248×138px` | `58×46px` | `12.0px / 14.0px` | `false` (`1024/1024`) |
| `768x1024` | `TB` | `1.000` | `768×822` | `89px` | 표시 | `248×138px` | `58×46px` | `12.0px / 14.0px` | `false` (`768/768`) |
| `390x844` | `TB` | `1.000` | `390×642` | `89px` | 숨김 | `248×138px` | `58×46px` | `12.0px / 14.0px` | `false` (`390/390`) |

- **검증 결과**:
  - `npm run typecheck`: 통과 (0 errors)
  - `npm run test`: 통과 — 8개 테스트 파일, 108개 테스트 전부 통과 (`web/src/__tests__/layout.test.tsx` 5건, `web/src/__tests__/app.test.tsx` 8건 포함)
  - `npm run build`: 통과 (`dist/index.html`, CSS 65.10 kB, JS 722.51 kB)

## 6. 교차 감사 후속 수정 — F-04, F-10(d), F-11 (web)
- **F-04 (Harness 스테일 기준 스펙 및 요청 중 캔버스 변경 방지)**:
  - `web/src/App.tsx`: `spec`·`workload`·`killed`(정렬 포함)의 정규화 시그니처(`canvasSignature` + `latestCanvasSigRef`)를 추적해 하네스 시작 시점(`harnessBaselineSig`)과 실시간 비교.
  - `web/src/components/HarnessPanel.tsx`: 시작 이후 캔버스가 바뀌면 HITL 카드에 `"현재 캔버스와 기준 스펙이 다릅니다"` 경고를 띄우고 `승인 및 적용` 버튼을 비활성화(거절·재실행은 유지). `POST /api/harness/start` 또는 `POST /api/harness/approve`가 진행 중인 동안 캔버스가 바뀐 경우에도 `VERIFIED`의 `resultSpec`이 더 최신인 캔버스를 덮어쓰지 않고 경고 배너(`harness-verified-stale`)를 표시.
- **F-10(d) (미소비 오류 시 메모리 승인 토큰 유지 / 소비·무효 오류 시 폐기)**:
  - `web/src/components/HarnessPanel.tsx`: 요청 전 토큰 선삭제를 제거하고, `NETWORK_ERROR`·`429 RATE_LIMITED` 등 서버 미소비 가능 오류에서는 메모리 토큰을 유지해 재시도 가능하게 변경. 성공(또는 재시도 새 토큰 교체)과 `401 UNAUTHORIZED`·`409 CONFLICT`·`404 NOT_FOUND`에서는 메모리 토큰을 즉시 폐기.
- **F-11 (web 상수 단일화 및 Eval 빈 상태 문구 정정)**:
  - `web/src/components/KpiHud.tsx`: `500` 리터럴 대신 `@shared/simulator`의 `HIGH_LATENCY_P95_MS`를 import.
  - `web/src/components/EvalTrustPanel.tsx`: 빈 상태(`latest === null`) 안내를 자동 업로드 가정 없이 아직 업로드된 리포트가 없다는 사실만 전달하도록 수정.
  - 참고: `docs/dev-log/wt-b.md`의 이전 `patch.ts` `if (replicas)` 언급은 `main`에 이미 `if (replicas !== undefined)`로 반영 완료됨(F-13).
- **회귀 테스트 추가** (`web/src/__tests__/app.test.tsx`):
  - F-04: 워크로드/캔버스 변경 시 스테일 경고·승인 비활성화·거절/재실행 가능 검증, 승인 요청 진행 중 프리셋 변경 시 `VERIFIED` 덮어쓰기 차단 검증.
  - F-10(d): 네트워크 오류 및 `429` 후 동일 메모리 토큰으로 재시도 성공 검증, `401`/`409` 응답 시 토큰 폐기 및 버튼 비활성화 검증.
  - F-11: `KpiHud`의 `HIGH_LATENCY_P95_MS` 경계 검증 및 `EvalTrustPanel` 사실 기반 빈 상태 문구 검증.
- **검증 결과**:
  - `npm run typecheck`: 통과 (0 errors)
  - `npm run test`: 통과 — 8개 테스트 파일, 117개 테스트 전부 통과 (`web/src/__tests__/app.test.tsx` 13건, `web/src/__tests__/layout.test.tsx` 5건)
  - `npm run build`: 통과 (`dist/index.html`, CSS 65.51 kB, JS 724.43 kB)


