<div align="center">

# 🏗️ ArchSim Studio

**트래픽 · 장애 · 비용을 미리 겪어 보는 아키텍처 시뮬레이터 + 승인형 AI 개선 에이전트**

[![Live Demo](https://img.shields.io/badge/Live_Demo-archsim--studio.hoy9209.workers.dev-0EA5E9?style=for-the-badge&logo=cloudflareworkers&logoColor=white)](https://archsim-studio.hoy9209.workers.dev)

![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)
![React Flow](https://img.shields.io/badge/React_Flow-FF0072)
![Hono](https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?logo=cloudflareworkers&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_API-8E75B2?logo=googlegemini&logoColor=white)
![MCP](https://img.shields.io/badge/Remote_MCP-000000?logo=modelcontextprotocol&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?logo=zod&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.12-3776AB?logo=python&logoColor=white)
![pytest](https://img.shields.io/badge/pytest-0A9EDC?logo=pytest&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?logo=githubactions&logoColor=white)

[![ci](https://github.com/92hoy/ArchSim-Studio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/92hoy/ArchSim-Studio/actions/workflows/ci.yml)
[![Offline Eval](https://github.com/92hoy/ArchSim-Studio/actions/workflows/offline-eval.yml/badge.svg?branch=main&event=push)](https://github.com/92hoy/ArchSim-Studio/actions/workflows/offline-eval.yml)
[![deploy](https://github.com/92hoy/ArchSim-Studio/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/92hoy/ArchSim-Studio/actions/workflows/deploy.yml)

<img src="docs/images/demo.gif" alt="대문에서 스튜디오를 열고 캐시가 죽으면 DB가 버틸까를 눌러 답을 본 뒤, 사용자를 100만 명으로 늘리자 주문 DB가 과부하로 바뀌고, 캐시를 켜면 다시 안정되는 데모" width="820" />

</div>

> **"DAU 50만인 커머스에서 캐시가 죽으면, DB는 버틸까? 100만이면?"**
>
> 질문 버튼을 누르면 조건을 적용해 바로 답합니다. 직접 부품을 끄거나 사용자를 늘려도 지연 · 가용성 · 단일 장애점(SPOF) · 월 비용이 바로 다시 계산됩니다.
> 여기에 **설계 패턴을 근거로 개선안을 내고, 사람이 승인해야만 적용하는 AI 에이전트**를 붙였습니다. 수치는 LLM이 아니라 계산 엔진이 구합니다.

| 🔗 바로가기 | |
| --- | --- |
| 라이브 데모 | **https://archsim-studio.hoy9209.workers.dev** (로그인 없이 바로 실행) · [스튜디오 바로 열기](https://archsim-studio.hoy9209.workers.dev/studio) |
| Remote MCP | `https://archsim-studio.hoy9209.workers.dev/mcp` · [클라이언트별 설정](mcp/client-configs.md) |
| 설계 문서 | [아키텍처](docs/architecture.md) · [시뮬레이터 계산식](docs/specs/simulator-math.md) |
| 자매 프로젝트 | [KRR Pulse](https://krr-pulse.hoy9209.workers.dev/#/ai) (메시지 브로커 비교 실험실, 메시지 큐 부품에서 바로 연결) |

## 🎯 목적

- **그림을 실험으로**: 구조도만으로는 보이지 않는 병목과 연쇄 장애를 숫자로 확인합니다.
- **LLM의 역할을 좁히기**: LLM은 구조와 개선안만 만들고, 성능과 비용 수치는 같은 입력에 항상 같은 답을 내는 엔진이 계산합니다.
- **AI의 변경을 통제하기**: 근거가 없으면 제안하지 않고, 승인 없이는 적용하지 않으며, 나빠지면 되돌립니다.
- **무료 티어 안에서 운영하기**: 시뮬레이션은 브라우저에서 돌리고, 한도를 넘으면 과금 대신 요청을 거절합니다.

## ✨ 주요 기능

| | 기능 | 설명 |
| :-: | --- | --- |
| 🚪 | **대문** | 프로젝트 소개를 읽으며 설계도에서 부품을 꺼 보고, 고른 질문이나 예시를 그대로 스튜디오에서 이어서 실험 |
| ❓ | **"만약에" 질문 버튼** | `캐시가 죽으면 DB가 버틸까?` · `몇 명까지 버틸까?` 같은 질문을 누르면 조건을 적용하고 원인까지 문장으로 답변 |
| 📐 | **프리셋 3종** | 커머스 50만 DAU · 실시간 채팅 · URL 단축기 구조로 바로 시작 |
| 💬 | **자연어 구조 생성** | 원하는 서비스를 문장으로 적으면 AI가 구조를 만들고, 규칙에 어긋나면 최대 2회 스스로 교정 (2026-12-28 현재 AI 응답이 늦어 실패할 수 있음) |
| ✏️ | **직접 편집** | 부품 추가 · 삭제 · 연결 · 되돌리기. AI의 개선안과 같은 규칙으로 검증 |
| 📈 | **트래픽 실험** | 하루 사용자를 1천에서 1억 명까지 슬라이더로 바꾸고, 어느 부품이 몇 명부터 포화되는지 확인 |
| 💥 | **장애 주입** | 부품을 끄고 캐시 스탬피드, 큐 백로그, 동기 경로 중단이 번지는 과정을 관찰 |
| 🔍 | **지표 상세** | 응답 속도 · 가용성 · 단일 장애점 · 월 비용을 누르면 어디서 나온 값인지 항목별로 표시 |
| 🤖 | **AI 자동 개선** | 진단 → 근거 검색 → 개선안 → 승인 → 재시뮬레이션. 전후 수치와 변경 내역, 근거 출처를 한 카드에서 확인 |
| ⏪ | **자동 롤백** | 가용성 하락 · p95 10% 이상 악화 · SPOF 증가가 나오면 원본을 유지하고 최대 2회 다시 제안 |
| 🔌 | **Remote MCP** | Claude · Cursor · VS Code · Gemini CLI에서 같은 엔진을 도구 4개로 호출하고, 화면에서 지금 설계도로 시험 호출 |
| 🔗 | **공유와 저장** | 링크 공유(설계도는 URL 해시에 담겨 서버로 전송되지 않음) · JSON 내보내기와 가져오기 · 스냅샷 |
| 📱 | **반응형 캔버스** | 진입 · 처리 · 캐시와 큐 · 작업 · 데이터의 다섯 칸 배치. 데스크톱 · 태블릿 · 모바일 화면에 맞춘 배치, 휴대폰은 끌어서 닫는 바텀시트 |

<details>
<summary>📸 스크린샷</summary>

**대문** (설계도의 부품을 바로 꺼 볼 수 있음)

![대문](docs/images/home.png)

**캐시 중단 + 하루 100만 명** (주문 DB 154%, 응답 속도 상한 도달)

![장애 주입](docs/images/overload.png)

**AI 개선안 승인** (제안 문구와 유사도는 화면 예시이고, 전후 수치는 실제 엔진의 계산값)

![개선안 승인](docs/images/approve.png)

**승인 후 검증 완료** (SPOF 1개 → 0개, 단계별 실행 기록)

![검증 완료](docs/images/verified.png)

**부품 추가** (이을 수 없는 곳은 목록에 나오지 않음)

![부품 추가](docs/images/add-node.png)

| 기본 화면 | 모바일 |
| :-: | :-: |
| <img src="docs/images/canvas.png" alt="커머스 50만 DAU 기본 화면" width="560" /> | <img src="docs/images/mobile.png" alt="모바일 화면" width="200" /> |

</details>

## 📊 시뮬레이션 예시

커머스 프리셋에서 상품 캐시만 껐을 때의 결과입니다. 라이브 데모에서 **캐시가 죽으면 DB가 버틸까?** 를 누른 뒤 하루 사용자를 늘리면 그대로 볼 수 있습니다.

| 트래픽 | 캐시 | DB 사용률 | p95 지연 | 가용성 |
| --- | :-: | :-: | :-: | :-: |
| 50만 DAU | 정상 | 46% | 76 ms | 99.49% |
| 50만 DAU | 중단 | 77% | 114 ms | 99.49% |
| 100만 DAU | 정상 | 93% | 261 ms | 99.49% |
| 100만 DAU | **중단** | **154%** | **10,000 ms (상한)** | **64.46%** |

> 50만에서는 캐시 없이도 버티지만, 100만에서는 DB가 용량을 넘어 요청이 실패하기 시작합니다. 수치는 구조를 비교하기 위한 근사값이며 벤더 견적이나 실측값이 아닙니다.

## 🧩 동작 방식

```mermaid
flowchart LR
    UI["🖥️ 브라우저<br/>React Flow 캔버스"]
    MC["🔌 MCP 클라이언트"]
    CI["🧪 GitHub Actions<br/>Python Eval"]
    W["☁️ Cloudflare Worker<br/>API · MCP · Harness"]
    S["📦 shared/<br/>Zod 스키마 + 계산 엔진"]
    G["✨ Gemini API"]
    D["🗄️ D1 · KV · Vectorize"]

    UI -->|"/api"| W
    MC -->|"/mcp"| W
    W --> G
    W --> D
    W --> S
    UI -->|"로컬 계산"| S
    CI --> S
```

- **스키마와 엔진은 한 곳에**: 화면 · 서버 · MCP · 평가가 모두 [`shared/`](shared)를 사용합니다. Python 평가도 식을 다시 구현하지 않고 [`shared/cli.ts`](shared/cli.ts)를 호출합니다.
- **시뮬레이션은 브라우저에서**: 슬라이더를 움직여도 서버를 호출하지 않아 Workers 무료 CPU 한도를 쓰지 않습니다.
- **2단 캐시**: 같은 생성 요청은 Cache API → KV 순으로 재사용하고, 읽을 때도 근거와 구조 규칙을 다시 검사합니다.

## 🤖 승인형 AI 개선 에이전트

```mermaid
flowchart LR
    A["진단과<br/>근거 검색"] --> C["개선안<br/>제안"]
    C --> D["🙋 사람<br/>승인"]
    D -->|승인| E["적용 후<br/>재시뮬레이션"]
    E -->|통과| F["✅ 반영"]
    E -->|"악화 시 롤백<br/>재시도 최대 2회"| C
    A -->|근거 부족| H["🛑 원본 유지"]
    D -->|거절| H
    E -->|재시도 소진| H
```

**수치 환각 차단과 변경 통제**

- **수치 필드 거부**: LLM 출력은 토폴로지 · 티어 · 레플리카로 제한합니다. 정의되지 않은 필드가 섞이면 strict 스키마가 거부하므로, 화면의 성능 · 비용 수치에 LLM이 관여하지 않습니다.
- **근거 없으면 중단**: 설계 패턴 25건을 Vectorize에서 검색하고, 유사도 0.65 미만은 근거로 인정하지 않습니다. 남은 근거가 없으면 LLM을 호출하지 않고 끝냅니다.
- **1회용 승인 토큰**: 256비트 난수를 발급하고 D1에는 SHA-256 해시만 저장합니다. 이미 쓴 토큰은 `409`로 거절합니다.
- **감사 로그**: 진단부터 롤백까지 모든 상태 전환을 D1에 기록합니다.

실제 Gemini로 확인한 결과(2026-12-23): 커머스 프리셋의 개선안을 승인하자 가용성이 99.49%에서 99.99%로 오르고 SPOF가 1개에서 0개로 줄었습니다. 새 화면에서도 2026-12-24에 같은 흐름을 확인했으며, 개선안이 나오기까지 1분 가까이 걸릴 수 있습니다.

## 🔌 Remote MCP

```bash
claude mcp add --transport http archsim https://archsim-studio.hoy9209.workers.dev/mcp
```

| 도구 | 하는 일 |
| --- | --- |
| `get_preset_architecture` | 바로 쓸 수 있는 예시 구조와 트래픽 조건 조회 |
| `parse_and_validate_architecture` | 스키마와 7가지 구조 규칙 검증 |
| `simulate_architecture` | 처리량 · 지연 · 가용성 · SPOF · 월 비용 계산 |
| `verify_architecture_patch` | 변경 전후를 비교해 개선 · 유지 · 악화 판정 |

인증 없이 쓸 수 있고 네 도구 모두 읽기 전용입니다. Claude Desktop · Cursor · VS Code · Gemini CLI는 [클라이언트별 설정](mcp/client-configs.md)을 참고하세요.

## 🧪 평가

골든 시나리오 28건을 `main` 푸시와 PR마다 GitHub Actions에서 검사합니다. 하나라도 기준에 못 미치면 실패합니다.

| 지표 | 통과 기준 | 결과 (2026-12-28) |
| --- | :-: | :-: |
| 스키마 유효성 | 90% 이상 | 100% |
| 진단 정확도 | 85% 이상 | 100% |
| 환각률 | 5% 이하 | 0% |
| 가드레일 통과율 | 95% 이상 | 100% |

> 이 결과는 **LLM을 호출하지 않는 규칙 회귀 검사**이며 실제 모델의 품질 점수가 아닙니다. 실제 Gemini 출력을 다른 모델이 채점하는 평가는 수동으로 실행하며, 아직 통과 결과를 확보하지 못했습니다.

## 🛡️ 공개 배포 보안

- **Rate Limit**: 쓰기 · LLM · MCP 도구 요청을 IP당 60초 20회로 제한하고, 넘으면 `429`를 반환합니다.
- **출처 검사**: 쓰기 요청은 JSON과 같은 출처(또는 localhost)만 허용해, 다른 사이트가 방문자의 브라우저로 요청하지 못하게 합니다.
- **요청 크기 제한**: 요청 본문은 64KB까지만 받습니다.
- **비밀값 분리**: Gemini 키는 Worker Secret으로만 보관하고, 요청 본문과 승인 토큰은 로그에 남기지 않습니다.

## 🚀 로컬 실행

### 1. 화면만 실행 (키 불필요)

Node 22.19 이상이 필요합니다. 캔버스와 시뮬레이션은 이것만으로 동작합니다.

```bash
git clone https://github.com/92hoy/ArchSim-Studio.git
cd ArchSim-Studio
npm ci
npm run dev            # http://localhost:5173
```

### 2. API와 MCP까지 실행

```bash
npm run build
npm run dev:worker     # http://localhost:8787
```

AI 기능에 필요한 키와 데이터 설정은 [인수인계 문서](docs/HANDOFF.md)에 있습니다.

### 3. 테스트와 평가

Python 평가에는 [uv](https://docs.astral.sh/uv/)가 필요합니다.

```bash
npm run typecheck && npm run test && npm run build
uv run --python 3.12 --project evals pytest evals/tests -q
```

## 🗂️ 프로젝트 구조

```
ArchSim-Studio/
├── shared/                 # 스키마 · 7가지 구조 규칙 · 계산 엔진 · API 계약 (단일 원천)
├── web/                    # 대문 · React Flow 캔버스 · 질문 버튼 · 편집 · 승인 카드
├── worker/                 # Hono API · Gemini 호출 · 근거 검색 · 캐시
├── harness/                # 진단부터 승인 · 롤백까지의 상태 머신
├── mcp/                    # Remote MCP 서버와 도구 4개
├── evals/                  # Python 평가 · 골든 시나리오 28건
├── db/migrations/          # D1 테이블 (스냅샷 · 실행 기록 · 평가 결과)
├── docs/                   # 아키텍처 · 스펙 · 의사결정 기록 · 개발 로그
└── wrangler.jsonc          # Cloudflare Workers 배포 설정
```

## 🛣️ 로드맵

- [x] **Step 1**: 단일 스키마 · 결정론적 시뮬레이터 · 구조 규칙
- [x] **Step 2**: Worker API · MCP 도구 4개 · 승인형 개선 에이전트 · 캔버스 UI
- [x] **Step 3**: 골든 시나리오 평가 · CI · Cloudflare 자동 배포
- [x] **Step 4**: 교차 감사 13건 검토, 심각도 높음 2건을 포함한 주요 항목 수정
- [x] **Step 5**: 실제 Gemini 연결 · 구조 생성과 개선안 승인 흐름 확인
- [x] **Step 6**: 질문 버튼 · 직접 편집 · 링크 공유 · 설계도 디자인으로 UX 개편
- [x] **Step 7**: 대문 추가 · 역할별 다섯 칸 배치로 스튜디오 재설계
- [ ] **Step 8**: 자연어 구조 생성의 응답 시간 초과 해결 · 실제 Gemini 출력 품질 평가 통과 · iPad Safari 실기기 확인

## 💡 만들면서 고민한 것

- **LLM이 숫자를 지어내는 문제**: 프롬프트로 부탁하는 대신, 출력 스키마에서 수치가 들어갈 자리를 없앴습니다. 토폴로지 품질은 여전히 틀릴 수 있어 구조 규칙과 평가로 감시합니다. → [ADR-003](docs/adr/ADR-003.md)
- **AI에게 어디까지 맡길까**: 좋아 보이는 개선안도 다른 지표를 악화시킬 수 있습니다. 승인 전에 전후 수치를 보여 주고, 적용할 때 한 번 더 계산해 나빠지면 되돌립니다. → [ADR-004](docs/adr/ADR-004.md)
- **평가와 운영의 불일치**: 교차 감사에서 평가가 운영과 다른 모델과 프롬프트를 쓰는 것을 발견했습니다. 지금은 평가도 운영 Worker의 프롬프트와 스키마를 그대로 호출합니다. → [감사 보고서](docs/dev-log/cross-audit.md)
- **드래그할 때 깜빡이는 캔버스**: 프레임마다 노드 객체를 새로 만들어 React Flow가 노드를 숨겼다 다시 그리고 있었습니다. 움직이지 않은 객체를 재사용해 드래그 1회당 숨김 전환을 359회에서 0회로 줄였습니다. → [측정 기록](docs/dev-log/canvas-flicker.md)
- **처음 온 사람이 무엇을 할지 모르는 문제**: 조작법을 설명하는 대신 궁금할 만한 질문을 버튼으로 꺼냈습니다. 답 문장도 LLM이 아니라 시뮬레이션 결과에서 만듭니다. → [개편 기록](docs/dev-log/blueprint-ux.md)

<sub>공개 사이트는 Cloudflare Workers 무료 티어에서 운영합니다. 현재 상태와 미검증 항목은 [인수인계 문서](docs/HANDOFF.md)에 있습니다.</sub>
