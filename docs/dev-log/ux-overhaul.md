# ArchSim Studio UI/UX 대개편 Dev Log (`feat/ux-overhaul`)

## 1. 캔버스 드래그 시 빈 화면 버그 재현 및 원인 분석
- **재현 환경**: Headless Chrome (`1440×900`, 기존 `dist/` 빌드 정적 서빙, CDP 마우스 드래그).
- **재현 결과**:
  - 드래그 전: `canvasRect: 768×750.5`, `visibleNodes: 3/8`, `viewportTransform: translate(0px, 180px) scale(1)`.
  - 캔버스 빈 영역을 우하단 방향으로 연속 드래그 후: `viewportTransform: translate(1600px, 1380px) scale(1)`, `visibleNodes: 0/8` (완전한 빈 도트 그리드 화면).
- **근본 원인**:
  1. `ReactFlow`에 `translateExtent`가 지정되지 않아 기본값 `[[-∞, -∞], [+∞, +∞]]`로 동작하며 무한 패닝이 허용됨.
  2. 초기 뷰포트가 `zoom = 1` 고정 프레임으로 잡혀 일부 노드만 보였고, 좁은 화면·고배율(`1.6x`)에서 비직사각형 DAG의 빈 모서리로 패닝할 때 가시 노드 0개 상태를 막아주는 가드가 없었음.
  3. 데스크톱에서 좌·우 사이드바와 상단 KPI HUD가 항상 열려 있어 1440×900 기준 캔버스 면적 비율이 44.5%에 불과했음.
- **해결**:
  - 캔버스 컨테이너에 `w-full h-full min-h-0 min-w-0 overflow-hidden` 적용.
  - `ReactFlow`에 `onlyRenderVisibleElements={false}`, `fitView`, `minZoom={0.35}`, `maxZoom={1.6}`, 노드 경계 + 패딩(`72px`) 기반 `translateExtent` 적용.
  - `onMoveEnd`에 `clampViewportForVisibility` 가드를 추가해 희소 DAG의 빈 모서리로 최대 배율(`1.6x`)·좁은 화면(`360×740`)에서 대각선 끝까지 드래그해도 최소 1개 노드가 화면 안에 유지되도록 보장.
  - 캔버스 우하단에 항상 보이는 `[화면 맞춤]` `[장애 초기화]` 버튼 고정 배치.

## 2. 주요 구현 및 설계 결정
- **오버플로·겹침 0건 구조**:
  - 루트 컨테이너를 `h-[100dvh] w-full max-w-full flex flex-col overflow-hidden`, 모든 주요 자식을 `min-w-0 min-h-0`으로 고정해 바·캔버스·드로어 간 침범 차단.
  - `web/src/lib/layout.ts`: `@dagrejs/dagre` v3 `ranksep`(LR `140`, TB `132`, 모두 `>= 120`) 및 `nodesep`(LR `92`, TB `88`, 모두 `>= 80`), `NODE_WIDTH = 240`, `NODE_HEIGHT = 172` 적용. 2랭크 이상 건너뛰는 장거리 동기 엣지는 중간 랭크 노드와 라벨 충돌을 막기 위해 굵은 크리티컬 선으로 강조하고 라벨을 생략.
  - `ArchNodeCard.tsx`: 고정 폭 `240px`, `truncate`, 상태 배지(SPOF/크리티컬/과부하/중단)를 인플로우 flex 행으로 배치해 텍스트 겹침 원천 차단.
- **3단계 반응형과 3스텝 UX (`프리셋 선택 → 트래픽/Kill → AI 자동 개선 전/후 비교`)**:
  - `TopBar.tsx`: 상단 1줄 슬림 바(`54px`) — 로고, 자연어 입력창(좁은 화면에서는 팝오버로 접힘), 프리셋 칩 3개(`커머스 50만 DAU`, `실시간 채팅`, `URL 단축기`, 모바일에서는 드롭다운), `[스냅샷]`, `[AI Eval]`, `[MCP 연동]` 모달 버튼.
  - `GuideBanner.tsx`: 첫 진입 1줄 가이드 배너(닫기 가능, `localStorage` 안전 저장 `safeStorageGet`/`safeStorageSet`으로 저장소 차단 환경에서도 예외 없음). 모바일(`<640px`)에서는 3단계가 잘리지 않도록 축약 문구 표시.
  - `BottomControlBar.tsx` + `KpiHud.tsx`: 하단 단일 컨트롤 바 — DAU 로그 슬라이더 1개(DAU + 계산된 TPS), KPI 4개(`p95 지연`, `가용성`, `SPOF`, `월 비용`), `[AI 자동 개선]` CTA 1개(병목/SPOF/단절 감지 시 강조). 데스크톱 1줄, 태블릿 1줄 압축 칩 + 44px 버튼, 모바일 2×2 KPI + `safe-pb`/`100dvh`.
  - `WorkspaceDrawer.tsx`: 데스크톱(`>=1024px`) 평소 닫힘 → 클릭 시 우측 도킹 드로어, 태블릿(`768~1023px`) 우측 슬라이드 오버 드로어, 모바일(`<768px`) 하단 바텀 시트(열려도 캔버스 크기 불변). `useDialogA11y`로 Esc 닫기, 닫기 버튼, 포커스 이동·복귀, ARIA role/modal 지원 및 `prefers-reduced-motion` 존중.
  - `InspectorPanel.tsx`: 상단 대형 `[노드 장애 주입 (Kill)]` 토글(`min-h-[48px]`)과 핵심 3지표(포화도·지연·비용). 티어·레플리카·피크 배수·캐시 히트율·MQ 엔진은 기본 닫힘 `'고급 설정'` 아코디언에 수납. `mq` 노드 선택 시 `KRR Pulse 심화 브로커 시뮬레이터` 카드(`href=meta.drilldownUrl`, `target="_blank"`, `rel="noopener noreferrer"`)를 아코디언 밖에 눈에 띄게 배치.
  - `HarnessPanel.tsx` + `harnessStepper.ts`: `[AI 자동 개선]` 클릭 시 즉시 `/api/harness/start` 실행, 4단계 스텝퍼(`진단 → 근거 검색 → 승인 대기 → 검증 완료`, 미완료 단계는 절대 완료 표시 안 함), 전/후 KPI Delta 비교 카드, 패치 Diff·RAG 출처, `[승인 및 적용]`/`[거절]`, `FAILED_SAFE`·자동 롤백/재시도·503/429/422 쉬운 말 안내.
  - **안전 불변식 유지**: `approvalToken` 메모리 전용 보관, 캔버스 시그니처 변경 시 스테일 경고 및 승인 비활성화(F-04), 요청 진행 중 캔버스 변경 시 `VERIFIED` 덮어쓰기 차단(F-04), 네트워크/429 시 토큰 유지 및 401/409/404 시 토큰 폐기(F-10d), `HIGH_LATENCY_P95_MS` 공유 상수 사용 및 Eval `offline-mock` 경고/사실 기반 빈 상태 유지(F-11).
  - 미사용 `web/src/components/ControlPanel.tsx` 제거.

## 3. 자동화 테스트 및 빌드 검증
- `npm run typecheck`: 통과 (0 errors)
- `npm run test`: 통과 — 9개 테스트 파일, 132개 테스트 전부 통과 (`web/src/__tests__/layout.test.tsx` 7건, `web/src/__tests__/app.test.tsx` 15건 포함)
- `npm run build`: 통과 (`dist/index.html`, CSS 71.22 kB, JS 737.12 kB)

## 4. 실제 브라우저 검증 측정표 (Headless Chrome + `dist/` 서빙 + `contracts.ts` 모킹)

### 4-1. 프리셋 3종 × LR/TB 겹침 검증 (`1440×900`, `getBoundingClientRect`)
| 프리셋 | 방향 | 노드 수 | 엣지 라벨 수 | 노드-노드 겹침 | 라벨-노드 겹침 | 라벨-라벨 겹침 | 합계 |
|---|---|---:|---:|---:|---:|---:|---:|
| `commerce-500k` | LR | 8 | 5 | 0 | 0 | 0 | **0** |
| `commerce-500k` | TB | 8 | 5 | 0 | 0 | 0 | **0** |
| `realtime-chat` | LR | 8 | 5 | 0 | 0 | 0 | **0** |
| `realtime-chat` | TB | 8 | 5 | 0 | 0 | 0 | **0** |
| `url-shortener` | LR | 5 | 4 | 0 | 0 | 0 | **0** |
| `url-shortener` | TB | 5 | 4 | 0 | 0 | 0 | **0** |

### 4-2. 6개 해상도 종합 측정표 (콘솔 오류 0건)
| 해상도 | 가로 넘침 (`scrollW/innerW`) | 캔버스 크기 (면적 비율) | 노드·라벨 겹침 | 끝까지 드래그 후 최소 가시 노드 (min 0.35 / 기본 / max 1.6) | Kill 버튼 크기 (인스펙터) | `mq` KRR 링크 가시성 (`target`/`rel`) | 드로어/시트 모드 (열림 후 캔버스 크기) | 하네스 HITL 승인 화면 (스텝퍼 / 토큰 비노출) |
|---|---|---|---|---|---|---|---|---|
| `1440×900` | 없음 (`1440/1440`) | `1440×742` (**82.4%**) | **0** | **8 / 8 / 3** | `363×62px` | 가시 (`_blank`, `noopener noreferrer`) | `docked` (`1048×742`) | 표시 (`done,done,active,pending`, 노출 없음) |
| `1024×768` | 없음 (`1024/1024`) | `1024×610` (**79.4%**) | **0** | **8 / 8 / 3** | `335×79px` | 가시 (`_blank`, `noopener noreferrer`) | `docked` (`660×610`) | 표시 (`done,done,active,pending`, 노출 없음) |
| `820×1180` | 없음 (`820/820`) | `820×985` (83.5%) | **0** | **8 / 8 / 2** | `355×79px` | 가시 (`_blank`, `noopener noreferrer`) | `slide-over` (`820×985` 불변) | 표시 (`done,done,active,pending`, 노출 없음) |
| `768×1024` | 없음 (`768/768`) | `768×829` (81.0%) | **0** | **8 / 8 / 2** | `355×79px` | 가시 (`_blank`, `noopener noreferrer`) | `slide-over` (`768×829` 불변) | 표시 (`done,done,active,pending`, 노출 없음) |
| `390×844` | 없음 (`390/390`) | `390×549` (65.0%) | **0** | **6 / 6 / 1** | `362×62px` | 가시 (`_blank`, `noopener noreferrer`) | `bottom-sheet` (`390×549` 불변) | 표시 (`done,done,active,pending`, 노출 없음) |
| `360×740` | 없음 (`360/360`) | `360×445` (60.1%) | **0** | **4 / 4 / 1** (대각선 모서리 4방향 `2/2/2/1`) | `332×79px` | 가시 (`_blank`, `noopener noreferrer`) | `bottom-sheet` (`360×445` 불변) | 표시 (`done,done,active,pending`, 노출 없음) |

- **스크린샷 검수 후 보완 사항**:
  - `360×740`·`390×844` 초기 스크린샷에서 가이드 배너 긴 문구가 말줄임표(`...`)로 잘리는 것을 발견해, 모바일(`<640px`) 전용 3스텝 축약 문구(`1. 프리셋 → 2. 트래픽·Kill → 3. AI 개선 비교`)를 적용하고 바텀 시트 최대 높이를 `82dvh`로 조정한 뒤 재빌드·재검증 완료.

## 5. 미수행 / 범위 외 항목
- 백엔드(`worker/`), 공유 스키마(`shared/`), 루트 설정(`vite.config.ts`, `package.json`)은 수정 금지 규칙에 따라 변경하지 않음. 하네스 승인 화면의 실브라우저 확인은 `contracts.ts` 스키마(`HarnessActionResponseSchema`) 형식의 로컬 모킹 응답으로 수행함.
- 원격 푸시 및 Cloudflare 배포는 수행하지 않음.
