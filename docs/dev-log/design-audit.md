# 새 디자인 교차 감사 보고서

- **감사 대상 워크트리**: `design-audit` (`origin/main...HEAD`)
- **기준 문서**: `audit/BRIEF.md` 2~7장, 시안(`audit/reference.src.html`, `audit/reference/*.png`), 의도적 차이 기록(`docs/dev-log/landing.md`, `studio-canvas.md`, `studio-shell.md`)
- **열어 본 이미지 수**: 총 **61장**
  - 시안 대 우리 화면 비교 **28쌍 (56장 전수)**: `1440`, `1024`, `820`, `390` × `home`, `studio`, `overload`, `dbdown`, `fly`, `ai`, `selected`
  - 참고 확인 **5장**: `web/public/og.png` (1장), `audit/reference/{1440,1024,820,390}-home-full.png` (4장)
- **지적 요약**: 총 **16건** — 높음 **2건**, 중간 **5건**, 낮음 **9건**

---

## 1. 전반 확인 결과 (통과·유지 항목)

| 항목 | 확인 결과 | 증거 |
|---|---|---|
| `shared/`, `worker/`, `mcp/` 미변경 | **통과** (변경 0건) | `git diff origin/main...HEAD --stat -- shared worker mcp harness evals` 출력 없음 |
| `.ts`/`.tsx` 색 값·옛 팔레트 클래스 제거 | **통과** (`#rrggbb` 및 Tailwind 기본 팔레트 클래스 0건) | `web/src/**/*.{ts,tsx}` 정규식 검사 |
| 글꼴(Pretendard Variable) 및 외부 CDN 미사용 | **통과** (`@fontsource/ibm-plex-sans-kr` 제거, `pretendard` 번들 포함) | `package.json`, `web/src/index.css:2`, `http://localhost:8787/assets/index-CWeVDkAs.css` |
| 대문 첫 로딩 `@xyflow/react` 미포함 | **통과** (`hasReactFlow=False`) | `http://localhost:8787/` → `/assets/index-0xj8rqBm.js` (367,074B) |
| OG 메타·이미지(1200×630) | **통과** (`1200x630`, `http://localhost:8787/og.png` 200) | `web/index.html:10-20`, `web/public/og.png` |
| 대문 필수 문구·구역·푸터 링크 | **통과** (BRIEF 5장 문구 100% 일치, 허위 문구 없음) | `web/src/landing/Landing.tsx:19-34, 203-315` |
| KRR Pulse 링크 통일 | **통과** (대문·헤더·메뉴 줄·큐 카드·인스펙터 모두 `https://krr-pulse.hoy9209.workers.dev/#/ai`) | `shared/dsl/schema.ts:6`, `web/src/lib/links.ts`, `Landing.tsx`, `TopBar.tsx`, `SideRail.tsx`, `ArchNodeCard.tsx`, `InspectorPanel.tsx` |
| 기존 `main` 결함 3건 해소 | **통과** (팔레트 덮어쓰기 제거, 390px KRR Pulse 겹침 해소, 가용성 `< 99%` 장애 표시·라벨 고정) | `web/src/index.css:10`, `audit/ours/390-studio.png`, `web/src/components/KpiHud.tsx:46-56` |
| BRIEF 7장 신규 테스트 11종 작성 | **코드 존재 확인** (실행은 미확인, 5장 참조) | `root.test.tsx`, `flow.test.ts`, `lanes.test.ts`, `landing.test.tsx`, `app.test.tsx` |
| 기존 `actions` 기능 보존 | **통과** (기존 16개 기능 모두 유지 + `reset`, `zoom-in`, `zoom-out`, `fit`, `mcp-copy`, `mcp-cursor` 추가) | `origin/main:web/src/App.tsx` vs `HEAD:web/src/App.tsx:605-642` |

---

## 2. 지적 사항 목록

### 높음 (2건)

#### [H-1] 모바일·태블릿 `말로 설계도 그리기` 시트에서 5자 미만 입력 시 오류가 모달 뒤에 가려져 보이지 않음
- **심각도**: 높음 (기능 버그)
- **증거**: `web/src/components/TopBar.tsx:45-48, 124-136, 151-170`, `web/src/components/ui.tsx:94`
- **내용**: 1024px 미만(`!isDesktop`)에서 `말로 설계도 그리기` 버튼으로 `prompt-sheet`(`Sheet`, `z-50`, 배경 `bg-bg/75`)를 연 뒤 5자 미만을 입력하고 `그리기`를 누르면 `handleGenerate`가 `setGenError(...)`만 호출하고 `promptOpen`을 닫지 않은 채 반환한다. 그러나 `genError` 알림은 `TopBar` 하단(`z-40`)에 렌더되어 `z-50` 모달 백드롭 뒤에 가려진다. 사용자는 오류 메시지를 보지 못하고 버튼이 아무 반응 없는 것처럼 겪는다.
- **BRIEF 근거**: 3장(버튼의 실패 상태·피드백 제공), 7장("아무 반응이 없는 항목이 0개여야 한다").
- **고칠 방법**: `prompt-sheet` 내부 폼 아래에도 `genError`를 인라인(`role="alert"`)으로 표시하고, 모달이 열려 있을 때는 바깥 `z-40` 오류 팝오버를 중복 렌더하지 않는다.

#### [H-2] 대문(`Landing`) 질문 버튼 선택 상태(`aria-pressed="true"`)에서 빨강 결과 배지 대비가 4.15:1로 4.5:1 기준 미달
- **심각도**: 높음 (접근성 — 대비 기준 위반)
- **증거**: `web/src/index.css:130, 133`, `web/src/landing/landing.css:27`, 비교: `web/src/components/studio.css:41`
- **내용**: 스튜디오(`.question .badge`)는 `studio.css:41`에서 배지 바탕을 `color-mix(in srgb, currentColor 15%, var(--color-panel))`으로 고정해 선택 상태에서도 대비 5.72:1을 유지했다. 반면 대문(`.ld-q .badge`)에는 이 보정이 빠져 있어 `.badge` 기본값(`color-mix(in srgb, currentColor 15%, transparent)`)을 그대로 쓴다. 대문에서 `사용자가 10배로 늘면?`(`463%`)이나 `DB가 꺼지면?`(`멈춤`)을 눌러 `.ld-q[aria-pressed="true"]`가 되면 버튼 바탕 `#2c313a` 위에 15% `#ff7d76`이 겹쳐 실효 배경이 `#4c3d43`이 되고, 글자 `#ff7d76`과의 WCAG 대비가 **4.15:1**로 4.5:1 기준을 밑돈다.
- **BRIEF 근거**: 7장("글자 대비 4.5:1 이상").
- **고칠 방법**: `web/src/index.css:130`의 `.badge` 바탕 자체(또는 `web/src/landing/landing.css`의 `.ld-q .badge`)를 `color-mix(in srgb, currentColor 15%, var(--color-panel))`으로 고정한다.

---

### 중간 (5건)

#### [M-1] 820px(태블릿 세로)에서 펼침 메뉴(`Flyout`)가 아래 시트가 아니라 화면 중앙 모달로 열림
- **심각도**: 중간 (시안·BRIEF 불일치)
- **증거**: `audit/reference/820-fly.png` vs `audit/ours/820-fly.png`, `web/src/components/Flyout.tsx:10, 18-24`, `web/src/components/ui.tsx:94, 99-103`
- **내용**: `Flyout.tsx:10` 주석도 "1024px 미만에서는 아래에서 올라오는 시트로 연다"고 명시하고 시안 `820-fly.png`도 하단 시트로 열린다. 그러나 `Flyout`이 공용 `Sheet`(`ui.tsx:94`)를 호출하고, `Sheet`는 `sm:items-center sm:p-5`(`sm` = 640px)를 적용하므로 640~1023px 폭(820px 포함)에서는 화면 정중앙 모달로 표시된다(`390-fly.png`만 하단 시트).
- **BRIEF 근거**: 2장(시안 기준), 3장("메뉴 줄이 헤더 아래에 가로로 놓이고... 펼침 메뉴는 아래에서 올라오는 시트로 열린다").
- **고칠 방법**: `Sheet`에 하단 시트 기준 폭을 제어하는 prop(예: `bottomUntil="lg"` 또는 `placement="bottom"`)을 추가해 `Flyout`이 `asSheet`일 때 1024px 미만 전 구간에서 `items-end`, `rounded-t-[14px]` 하단 시트로 열리게 한다.

#### [M-2] 스튜디오에서 부품 끄기·질문 실행 후 `motion.delays`가 초기화되지 않아 이후 hover·선택 테두리 반응이 지연됨
- **심각도**: 중간 (인터랙션 버그)
- **증거**: `web/src/App.tsx:147-153`, `web/src/index.css:154`, 비교: `web/src/landing/Landing.tsx:199-203`
- **내용**: `Landing.tsx:199-203`은 파동 시간(`spec.nodes.length * WAVE_MS + 600`ms) 후 `origins`를 비워 카드의 `--w` 지연을 `0ms`로 되돌린다. 반면 `App.tsx:148-152`의 `wave()`는 `motion.delays`를 설정한 뒤 초기화하는 `useEffect`가 없다. `.node-card`(`index.css:154`)가 `border-color 300ms var(--w, 0ms)`를 쓰므로, 예를 들어 `DB가 꺼지면?`을 누른 뒤 `웹/앱 고객` 등 먼 부품에 마우스를 올리거나 클릭 선택해도 테두리 강조가 320ms(노드가 많으면 그 이상) 뒤에 늦게 반응한다.
- **BRIEF 근거**: 4장("부품을 끈다 | 영향이 이어진 순서대로 한 칸에 80ms씩 번지며 카드와 선의 상태가 바뀐다"; 호버·초점은 즉각 반응).
- **고칠 방법**: `App.tsx`에 `motion.delays !== NO_WAVE`일 때 `spec.nodes.length * WAVE_MS + 600`ms 뒤 `delays`만 `NO_WAVE`로 초기화하는 `useEffect`를 추가한다.

#### [M-3] 데스크톱에서 AI 자동 개선 패널이 열린 상태로 새 설계도를 열어도 AI 패널이 닫히지 않음
- **심각도**: 중간 (상태 버그)
- **증거**: `web/src/App.tsx:266-277, 793-805`
- **내용**: `openDesign`(프리셋 전환, AI 신규 생성, 스냅샷 불러오기, 공유 링크·JSON 열기 공통)이 `spec`과 `workload`를 교체하면서 `drawerTab`을 `'inspector'`로 돌리지 않고 `drawerOpen`도 닫지 않는다. PC에서 AI 자동 개선 화면(`drawerTab === 'harness'`)을 열어 둔 채 `설계도` 메뉴에서 다른 프리셋을 고르거나 스냅샷을 열면 캔버스는 새 설계도로 바뀌지만 오른쪽 패널은 이전 설계도의 AI 승인 화면(stale 경고 상태)으로 가려진 채 남는다.
- **BRIEF 근거**: 3장(오른쪽 패널 동작), 7장(메뉴 항목 동작 검증).
- **고칠 방법**: `openDesign` 안에서 `setDrawerTab('inspector')`와 `setDrawerOpen(false)`를 함께 호출한다.

#### [M-4] 요구된 기능 확인표 파일 `docs/dev-log/design-landing.md` 미생성 및 실서버 기능 검증 미완료
- **심각도**: 중간 (완료 산출물 누락)
- **증거**: `docs/dev-log/` 파일 목록(`design-landing.md` 없음), `docs/dev-log/studio-shell.md:57-59`("AI, 저장, 평가, MCP 서버의 응답은 가짜로 넣었다. 실제 서버와의 연결은 합친 뒤 확인해야 한다")
- **내용**: BRIEF 3장은 작업 완료 후 모든 기능을 하나씩 눌러 확인하고 `docs/dev-log/design-landing.md`에 표로 남기라고 지정했다. 해당 파일이 존재하지 않으며, `studio-shell.md`에 남은 표도 캔버스·대문 합치기 전 가짜 응답 기준이어서 합본 기준 실서버(AI·저장·평가·MCP) 및 대문→스튜디오 쿼리(`?try=`, `?preset=`, `?open=`) 확인 기록이 빠져 있다.
- **BRIEF 근거**: 3장("끝난 뒤 하나씩 눌러 모두 되는지 확인해 `docs/dev-log/design-landing.md`에 표로 남긴다"), 7장("대문 메뉴 줄, 푸터, 스튜디오 메뉴 줄의 모든 항목을 PC와 휴대폰에서 하나씩 눌러 결과를 확인한다").
- **고칠 방법**: 합본 실행 앱에서 실서버 API 연동과 대문→스튜디오 전환을 PC·모바일로 모두 눌러 확인한 뒤 `docs/dev-log/design-landing.md`에 결과 표를 작성한다.

#### [M-5] 빠른 검색(`CommandSheet`)의 키보드 탐색에 `combobox`/`listbox` ARIA 역할·선택 알림 누락
- **심각도**: 중간 (접근성)
- **증거**: `web/src/components/CommandSheet.tsx:29-54`
- **내용**: 빠른 검색 입력창은 `ArrowDown`/`ArrowUp`으로 강조 항목(`highlighted`)을 옮기고 `Enter`로 실행하지만, 입력창에 `role="combobox"`, `aria-controls`, `aria-activedescendant`가 없고 목록에도 `role="listbox"` / `role="option"` / `aria-selected`가 없다. 스크린 리더 사용자는 방향키로 이동할 때 현재 선택된 항목을 인지할 수 없다.
- **BRIEF 근거**: 7장(키보드 접근성 완료 기준).
- **고칠 방법**: 입력창에 `role="combobox"`, `aria-expanded="true"`, `aria-controls`, `aria-activedescendant={list[at]?.id}`를 부여하고, 목록 컨테이너에 `role="listbox"`, 각 행에 `id`와 `role="option"`, `aria-selected={i === at}`를 연결한다.

---

### 낮음 (9건)

#### [L-1] `index.css` 밖 CSS 파일에 `rgb(...)` 색 값 2곳 잔존 및 `index.css` 내 비토큰 hex 2곳
- **심각도**: 낮음 (규칙 경미 위반)
- **증거**: `web/src/components/studio.css:25` (`box-shadow: 0 20px 50px rgb(0 0 0 / 0.75)`), `web/src/landing/landing.css:90` (`box-shadow: 0 20px 40px rgb(0 0 0 / 0.65)`), `web/src/index.css:168-169` (`#2a191b`, `#3b1d1f`)
- **내용**: `.ts`/`.tsx` 파일에는 색 값이 전혀 없으나, 보조 CSS 두 곳에 `rgb(0 0 0 / ...)` 그림자 색이 직접 적혀 있고 `index.css` 안에서도 과부하/멈춤 카드 배경 두 값이 `@theme` 토큰 대신 literal hex로 쓰였다.
- **BRIEF 근거**: 3장("색 값은 `index.css` 한 곳에 토큰으로만 둔다").
- **고칠 방법**: `studio.css:25`, `landing.css:90`은 `color-mix(in srgb, var(--color-bg) 75%, transparent)` 등 토큰 기반 표현으로 바꾸고, `index.css:168-169`의 두 색도 `@theme`에 `--color-card-bad`, `--color-card-bad-head` 토큰으로 정의한다.

#### [L-2] 스튜디오에서 부품 선택만으로 비인접 카드·선이 계속 흐려짐
- **심각도**: 낮음 (시안·BRIEF 차이)
- **증거**: `web/src/components/ArchCanvas.tsx:201`, `audit/reference/1440-fly.png` vs `audit/ours/1440-selected.png`, `audit/ours/1024-selected.png`
- **내용**: 시안(`reference.src.html:244`)은 마우스를 올릴 때만 비인접 요소를 흐리게 한다. 우리 스튜디오는 `hoverRef.current ?? focusRef.current ?? latestRef.current.selectedNodeId`로 선택만 해도 비인접 부품과 선을 `opacity: 0.28`로 유지해, 부품을 고른 상태에서 전체 설계도의 병목 변화를 함께 읽기 불편하다(`studio-canvas.md`에 의도적 차이로 적혀 있지 않음).
- **BRIEF 근거**: 4장("부품에 마우스를 올리거나 초점을 둔다 | 직접 이어진 선과 부품만 남고 나머지는 흐려진다").
- **고칠 방법**: 의도한 변경이 아니라면 `ArchCanvas.tsx:201`에서 `selectedNodeId` 폴백을 제거해 `hoverRef.current ?? focusRef.current`만 반영한다.

#### [L-3] 820px 스튜디오 화면에서 카드 역할 아이콘 생략 (`studio-canvas.md` 미기록)
- **심각도**: 낮음 (시안과 시각 차이)
- **증거**: `audit/reference/820-studio.png` vs `audit/ours/820-studio.png` (및 `820-overload.png`, `820-dbdown.png`), `web/src/lib/layout.ts:31-35`, `web/src/components/NodeCardView.tsx:49`
- **내용**: 이름 11px 이상을 보장하려고 배율 `< 0.85`에서 `compact-md`로 전환하며 역할 아이콘을 숨겼다. 대문(`820-home.png`)은 `landing.md`에 이 차이를 기록했으나, 스튜디오(`820-studio.png`)는 시안에 아이콘이 있는데도 `studio-canvas.md`에 기록되지 않았다.
- **BRIEF 근거**: 3장(카드 역할 아이콘과 11px 이름 유지 기준).
- **고칠 방법**: 의도적 절충이라면 `studio-canvas.md`에 명시하고, 아이콘을 유지하려면 `compact-md`에서 축소형 역할 칩(예: 18px)을 함께 두는 방식을 검토한다.

#### [L-4] `SideRail` `작동 원리` 버튼의 Safari 초점 복귀 누락
- **심각도**: 낮음 (접근성)
- **증거**: `web/src/components/SideRail.tsx:44-46, 52`
- **내용**: 다른 6개 레일 버튼은 Safari에서 클릭 시 초점이 잡히지 않는 문제를 막으려고 `onClick`에서 `e.currentTarget.focus({ preventScroll: true })`를 호출하지만, `작동 원리`(`open-how`, 52줄)에는 이 호출이 빠져 있다. Safari에서 마우스로 `작동 원리`를 열고 `Esc`로 닫으면 초점이 `작동 원리` 버튼으로 돌아오지 않을 수 있다.
- **BRIEF 근거**: 3장("Esc를 누르면 닫히고 초점이 연 버튼으로 돌아간다").
- **고칠 방법**: `SideRail.tsx:52`의 `onClick`도 `e.currentTarget.focus({ preventScroll: true }); onOpenHow();`로 맞춘다.

#### [L-5] `MetricSheet`가 열린 상태에서 `Ctrl+K`를 누르면 두 모달이 동시에 열림
- **심각도**: 낮음 (상태 버그)
- **증거**: `web/src/App.tsx:167-170, 372-377, 825-835`
- **내용**: `metric` 상태가 `sheet` 상태와 분리되어 있어, 지표 상세 시트(`MetricSheet`)를 연 상태에서 `Ctrl+K`를 누르면 `setMetric(null)`이 호출되지 않아 `MetricSheet`(`z-50`)와 `CommandSheet`(`z-50`)가 동시에 마운트된다.
- **BRIEF 근거**: 3장("메뉴는 한 번에 하나만 열린다").
- **고칠 방법**: `openSheet`와 `Ctrl+K` 단축키 핸들러에 `setMetric(null)`을 추가하고, `setMetric`으로 지표 시트를 열 때 `setFly(null)`·`setSheet(null)`을 호출한다.

#### [L-6] 스튜디오 `<h1>` 부재, `EvalTrustPanel` 헤딩 단계 건너뜀(`h2`→`h4`), 태블릿 `말로 그리기` Label-in-Name 불일치
- **심각도**: 낮음 (접근성)
- **증거**: `web/src/components/TopBar.tsx:80, 119-121`, `web/src/components/EvalTrustPanel.tsx:256`
- **내용**: (1) `/studio` 전체에 `<h1>`이 없고 `<h2>`부터 시작한다. (2) `EvalTrustPanel.tsx:256`이 `Sheet`의 `<h2>` 아래에서 `<h3>`를 건너뛰고 `<h4>`를 사용한다. (3) 태블릿(820px) `TopBar.tsx:119-121` 버튼은 화면 글자가 `말로 그리기`인데 `aria-label="말로 설계도 그리기"`로 덮어써 WCAG 2.5.3(보이는 이름 연속 포함)에 어긋난다.
- **BRIEF 근거**: 7장(접근성).
- **고칠 방법**: 스튜디오에 `<h1 className="sr-only">ArchSim Studio 스튜디오</h1>`를 추가하고, `EvalTrustPanel.tsx:256`을 `<h3>`로 변경하며, `TopBar.tsx:119`의 `aria-label`은 아이콘만 보이는 `viewportMode === 'mobile'`일 때만 지정한다.

#### [L-7] 포화 지점(`limit`)이 슬라이더 범위 밖일 때 포화 안내 문구까지 숨겨짐
- **심각도**: 낮음 (경계 버그)
- **증거**: `web/src/components/TrafficPanel.tsx:22, 54-60` vs `audit/reference.src.html:356`
- **내용**: `inRange`는 슬라이더 트랙 눈금(`dau-limit-mark`) 위치 계산용인데 `<p data-testid="dau-limit">` 문구까지 `inRange &&`로 감싸져 있어, 포화 DAU가 1억 명을 초과하거나 1천 명 미만이면 포화 안내 문구가 아예 표시되지 않는다.
- **BRIEF 근거**: 3장("하루 사용자 슬라이더와 포화 지점").
- **고칠 방법**: `dau-limit-mark`만 `inRange`로 감싸고, `<p data-testid="dau-limit">`는 `limit !== null`이면 항상 렌더한다.

#### [L-8] 820px `WorkspaceDrawer` 슬라이드오버 형태 및 DB/스토리지 카드 종류 문구 차이
- **심각도**: 낮음 (시안과 경미한 차이)
- **증거**: `audit/reference/820-selected.png`, `820-ai.png` vs `audit/ours/820-selected.png`, `820-ai.png` (`WorkspaceDrawer.tsx:22`), `audit/reference/1440-dbdown.png` vs `audit/ours/1440-dbdown.png` (`web/src/lib/format.ts:86-87`), `InspectorPanel.tsx:101, 148-167`
- **내용**: (1) 820px에서 `WorkspaceDrawer`가 바텀시트가 아닌 우측 슬라이드오버(384px)로 열린다(`origin/main` 태블릿 동작을 유지한 것이나 BRIEF 3장은 "기존 바텀시트"라고 적음). (2) `주문 DB` 꺼짐 카드의 종류 문구가 시안은 `DB`이나 우리 앱은 `데이터베이스`다(`storage`는 `저장소` vs `스토리지`). (3) 인스펙터에서 화면 라벨은 `대수`인데 증감 버튼·슬라이더 `aria-label`은 `레플리카 감소/증가/슬라이더`이고, 꺼짐 배지에 영문 `중단됨 (Kill)`이 남아 있다.
- **BRIEF 근거**: 2장(시안 기준), 3장(오른쪽 패널·카드).
- **고칠 방법**: 태블릿 슬라이드오버가 의도라면 `studio-shell.md`에 명시한다. 카드 종류 문구를 시안에 맞추려면 `NodeCardView.tsx`의 `nodeKindLabel`에서 `db`→`'DB'`, `storage`→`'저장소'`를 쓰고, `InspectorPanel.tsx`의 `aria-label`을 `대수 한 대 줄이기/늘리기/슬라이더`로, 배지를 `꺼짐`으로 통일한다.

#### [L-9] `HarnessPanel` 동적 Tailwind 클래스 패턴 및 삭제된 `data-testid` 4건
- **심각도**: 낮음 (유지보수 위험·테스트 계약 예외 확인)
- **증거**: `web/src/components/HarnessPanel.tsx:60` (`text-${tone}-fg`), `git diff origin/main...HEAD` `data-testid` 비교, `docs/dev-log/studio-shell.md:31`
- **내용**: (1) `HarnessPanel.tsx:60`의 `` `text-${tone}-fg` ``는 현재 다른 파일에 세 클래스가 존재해 빌드 CSS에 포함되었으나 Tailwind v4 정적 스캔에 취약하다. (2) `origin/main` 대비 삭제된 `data-testid`는 `mobile-menu-trigger`, `app-menu-sheet`, `drawer-tab-inspector`, `drawer-tab-harness` 4건이며(`studio-shell.md:31`에 기록됨), 나머지 기존 `data-testid`는 모두 유지되었다.
- **BRIEF 근거**: 7장("기존 `data-testid`는 유지한다").
- **고칠 방법**: `HarnessPanel.tsx:60`은 정적 클래스 맵으로 치환한다. 삭제된 4개 `data-testid`는 폐기된 UI(모바일 메뉴 시트·드로어 탭)에 해당하므로 외부 테스트 의존이 없음을 확정해 예외로 승인한다.

---

## 3. 28쌍 스크린샷 대조 요약

이미 `landing.md`, `studio-canvas.md`, `studio-shell.md`에 의도적 차이로 기록된 항목(첫 방문 안내 1줄, `피크 배수·캐시 히트율`, 답 아래 `원인 보기·AI로 고치기·원래대로`, 1024px 입력칸·검색·범례 2줄 유지, 820px/390px `말로 그리기` 버튼과 전체 부품 목록, 아래 줄 `자동 정렬` 추가, 선택 카드 위 `끄기` 버튼, AI 버튼 `고칠 곳 N개`, 1024px/390px 대문 `TB` 공용 카드 폭)은 결함에서 제외했다.

| 폭 | `home` | `studio` | `overload` | `dbdown` | `fly` | `ai` | `selected` |
|---|---|---|---|---|---|---|---|
| **1440** | 시안과 거의 동일 | 일치 (의도적 추가 요소만 차이) | 일치 (한계 눈금 포함) | `DB`→`데이터베이스` [L-8] | 일치 | 일치 (4단계·최대 사용률 포함) | 선택만으로 비인접 흐림 [L-2] |
| **1024** | 일치 (`TB` 아이콘 포함, 범례 1줄) | 일치 (의도적 2줄 하단 바) | 일치 | `DB`→`데이터베이스` [L-8] | 일치 | 일치 | 선택만으로 비인접 흐림 [L-2] |
| **820** | 일치 (`md` 아이콘 생략, `landing.md` 기록) | 카드 아이콘 생략 [L-3], 터치 핸들 표시 | 카드 아이콘 생략 [L-3] | 카드 아이콘 생략 [L-3], `데이터베이스` [L-8] | **중앙 모달로 열림 [M-1]** | 우측 슬라이드오버 [L-8] | 우측 슬라이드오버 [L-8] |
| **390** | 일치 | 일치 (KRR Pulse 겹침 해소 확인) | 일치 (카드 상단 잘림 없음) | 일치 | 일치 (하단 시트) | 일치 (하단 시트) | 일치 (하단 시트) |

---

## 4. 확인하지 못한 항목

1. **`npm run typecheck`, `npm run test`, `npm run build` 직접 실행**: 이 워크트리(`design-audit`)에 `node_modules`가 설치되어 있지 않고 코드·환경을 변경하지 않는 감사 원칙에 따라 직접 실행하지 못했다(테스트 코드 정적 검토만 수행).
2. **대문 하단 구역(`하는 일`, `예시 설계도`, `MCP/KRR Pulse`, `푸터`)의 우리 앱 실제 렌더 이미지**: `audit/reference/`에는 `*-home-full.png` 4장이 있으나 `audit/ours/`에는 첫 화면 `*-home.png` 4장만 있어, 하단 구역은 실제 스크린샷 대신 코드(`Landing.tsx`, `landing.css`)와 시안 전체 이미지로만 대조했다.
3. **실시간 브라우저 인터랙션·애니메이션·성능·실서버 API**: 동기 빛줄기 왕복, 비동기 점선 흐름, 80ms 파동 전파, 380ms 숫자 트윈, AI 승인 후 테두리 플래시, 40노드 드래그 프레임·재마운트 0회, `prefers-reduced-motion` 실제 렌더, Safari/실제 모바일 기기 동작, 백엔드 API(`/api/*`, `/mcp`) 실호출은 정적 코드·스크린샷 및 `http://localhost:8787` 정적 자산 응답(`/`, `/studio`, `/og.png`, 진입 JS/CSS)까지만 확인했다.
