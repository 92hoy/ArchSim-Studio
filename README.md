<div align="center">

# 🏗️ ArchSim Studio

**서버 구조를 그리고, 트래픽과 장애를 미리 겪어 보는 웹 스튜디오**

AI는 구조와 개선안만 제안합니다. 지연, 가용성, 비용은 계산 엔진이 구하고,<br>
개선안은 사람이 승인해야 적용됩니다.

[![ci](https://github.com/92hoy/ArchSim-Studio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/92hoy/ArchSim-Studio/actions/workflows/ci.yml)
[![Offline Eval](https://github.com/92hoy/ArchSim-Studio/actions/workflows/offline-eval.yml/badge.svg?branch=main&event=push)](https://github.com/92hoy/ArchSim-Studio/actions/workflows/offline-eval.yml)
[![deploy](https://github.com/92hoy/ArchSim-Studio/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/92hoy/ArchSim-Studio/actions/workflows/deploy.yml)

### [🚀 라이브 데모 열기](https://archsim-studio.hoy9209.workers.dev)

로그인 없이 바로 실행됩니다.

[써 보기](#-30초-만에-써-보기) · [주요 기능](#-주요-기능) · [동작 원리](#-동작-원리) · [MCP 연결](#-mcp-연결) · [로컬 실행](#-로컬-실행) · [문서](#-문서)

<img src="docs/images/canvas.png" alt="커머스 50만 DAU 프리셋을 연 캔버스. 주문 DB가 단일 장애점으로 표시되고, 아래에 p95 지연, 가용성, SPOF, 월 비용이 나온다" width="100%">

</div>

## ⚡ 30초 만에 써 보기

> **"캐시가 죽으면 DB가 버틸까?"** 를 직접 확인해 봅니다.

1. [라이브 데모](https://archsim-studio.hoy9209.workers.dev)를 열면 **커머스 50만 DAU** 구조가 나타납니다.
2. **상품 캐시**를 누르고 오른쪽 패널에서 **노드 장애 주입 (Kill)** 을 누릅니다. DB 부하가 오르지만 아직 버팁니다.
3. 트래픽을 **72만 DAU**로 올립니다. 이번에는 DB가 용량을 넘습니다.

| 상황 | DB 사용률 | p95 지연 | 가용성 |
|---|---:|---:|---:|
| 50만 DAU, 정상 | 46% | 76 ms | 99.49% |
| 50만 DAU, 캐시 중단 | 77% | 114 ms | 99.49% |
| 72만 DAU, 정상 | 67% | 97 ms | 99.49% |
| **72만 DAU, 캐시 중단** | **111%** | **10,000 ms (상한)** | **89.54%** |

<img src="docs/images/kill.png" alt="72만 DAU에서 상품 캐시를 중단한 화면. 주문 DB가 포화되어 p95 지연이 상한에 닿고 가용성이 89.541%로 떨어졌다" width="100%">

## ✨ 주요 기능

<table>
<tr>
<td width="50%" valign="top">

### 📐 말이나 프리셋으로 시작
원하는 서비스를 문장으로 적으면 AI가 구조를 만듭니다. 커머스, 실시간 채팅, URL 단축기 프리셋으로 바로 시작할 수도 있습니다.

</td>
<td width="50%" valign="top">

### 💥 트래픽과 장애 실험
1천에서 1억 DAU까지 트래픽을 바꾸고 노드를 끄면, 병목과 단일 장애점, 월 비용이 바로 다시 계산됩니다.

</td>
</tr>
<tr>
<td valign="top">

### 🤖 승인 후에만 적용되는 AI 개선
AI가 설계 패턴을 근거로 개선안을 냅니다. 전후 수치를 비교해 승인하고, 적용한 결과가 나빠지면 자동으로 되돌립니다.

</td>
<td valign="top">

### 🔌 AI 도구에서 바로 호출
Claude, Cursor, VS Code, Gemini CLI에서 같은 계산 엔진을 MCP 도구로 쓸 수 있습니다.

</td>
</tr>
</table>

<details>
<summary><b>📱 모바일 화면 보기</b></summary>
<br>
<div align="center">
<img src="docs/images/mobile.png" alt="세로 방향으로 배치된 모바일 캔버스" width="300">
</div>
</details>

## 🧠 동작 원리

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

| 고민 | 선택 | 결과 |
|---|---|---|
| AI가 성능 수치를 지어낸다 | LLM 출력의 성능 수치 필드를 스키마로 거부하고 [계산은 엔진이 전담](docs/adr/ADR-003.md) | 화면의 성능·비용 수치에 LLM이 관여하지 않음 |
| 자동 변경은 위험하다 | [1회용 승인 토큰과 회귀 검사](docs/adr/ADR-004.md) | 승인 전에는 그대로, 나빠지면 원본 유지 |
| 근거 없는 제안이 나온다 | 설계 패턴 25건을 검색해 유사도 0.65 미만은 제외 | 근거가 없으면 제안하지 않고 종료 |
| 화면과 서버의 계산이 어긋난다 | [스키마와 엔진을 `shared/` 한 곳에](docs/adr/ADR-002.md) | UI, API, MCP, Eval이 같은 코드를 사용 |
| 서버 비용이 부담된다 | [Cloudflare 무료 티어에 맞춘 구성](docs/adr/ADR-001.md), 시뮬레이션은 브라우저에서 실행 | 한도를 넘으면 과금 대신 요청을 거절 |

### AI 개선안이 적용되기까지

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

모든 단계 전환은 D1에 기록합니다. 상태 정의는 [MCP · Harness · Eval 스펙](docs/specs/mcp-harness-eval-spec.md)에 있습니다.

## 🔌 MCP 연결

```sh
claude mcp add --transport http archsim https://archsim-studio.hoy9209.workers.dev/mcp
```

인증 없이 쓸 수 있고, 도구 4개는 모두 읽기 전용입니다. Claude Desktop, Cursor, VS Code, Gemini CLI는 [클라이언트별 설정](mcp/client-configs.md)을 참고하세요.

| 도구 | 하는 일 |
|---|---|
| `get_preset_architecture` | 바로 쓸 수 있는 예시 구조와 트래픽 조건 조회 |
| `parse_and_validate_architecture` | 스키마와 7가지 구조 규칙 검증 |
| `simulate_architecture` | 처리량, 지연, 가용성, SPOF, 월 비용 계산 |
| `verify_architecture_patch` | 변경 전후를 비교해 개선·유지·악화 판정 |

## 🧪 테스트와 평가

`main`에 푸시할 때마다 GitHub Actions에서 아래 검사를 실행합니다.

- **앱**: 타입 검사, Vitest, 프로덕션 빌드
- **평가**: pytest와 골든 시나리오 28건. 네 가지 통과 기준은 스키마 유효성 90% 이상, 진단 정확도 85% 이상, 환각률 5% 이하, 가드레일 통과율 95% 이상입니다.

> [!NOTE]
> 자동으로 도는 평가는 LLM을 호출하지 않는 규칙 회귀 검사이며, 실제 모델의 품질 점수가 아닙니다. Gemini를 호출하는 평가는 수동으로 실행합니다.

## 🚀 로컬 실행

Node 22.19 이상이 필요합니다. 평가까지 돌리려면 [uv](https://docs.astral.sh/uv/)도 설치하세요.

```sh
git clone https://github.com/92hoy/ArchSim-Studio.git
cd ArchSim-Studio
npm ci
npm run dev
```

캔버스와 시뮬레이션은 이것만으로 동작합니다. API와 MCP까지 쓰려면 `npm run build` 후 다른 터미널에서 `npm run dev:worker`를 실행하세요. AI 기능에 필요한 키와 데이터 설정은 [인수인계 문서](docs/HANDOFF.md)에 있습니다.

```sh
# 전체 검사
npm run typecheck && npm run test && npm run build
uv run --python 3.12 --project evals pytest evals/tests -q
```

## 🛠️ 기술 스택

| 영역 | 사용 기술 |
|---|---|
| 화면 | React 19, TypeScript, React Flow, Tailwind CSS 4, Vite |
| 서버 | Cloudflare Workers, Hono, D1, KV, Vectorize |
| AI | Gemini API, MCP |
| 검증 | Zod, Vitest, pytest, GitHub Actions |

<details>
<summary><b>📁 폴더 구조</b></summary>

```text
shared/    스키마, 계산 엔진, API 계약 (단일 원천)
web/       React 캔버스 UI
worker/    Hono API, Gemini 호출, 근거 검색
harness/   진단부터 승인, 롤백까지의 상태 머신
mcp/       Remote MCP 서버와 도구
evals/     Python 평가와 골든 시나리오
db/        D1 마이그레이션
docs/      아키텍처, 스펙, 의사결정 기록
```

</details>

## 📚 문서

- [아키텍처](docs/architecture.md): 전체 구성과 신뢰 경계
- 스펙: [구조 DSL](docs/specs/dsl-spec.md) · [시뮬레이터 계산식](docs/specs/simulator-math.md) · [MCP · Harness · Eval](docs/specs/mcp-harness-eval-spec.md)
- 의사결정: [무료 단일 스택](docs/adr/ADR-001.md) · [단일 스키마](docs/adr/ADR-002.md) · [LLM 역할 제한](docs/adr/ADR-003.md) · [승인과 롤백](docs/adr/ADR-004.md)
- [인수인계](docs/HANDOFF.md): 현재 상태, 배포, 미검증 항목

---

<div align="center">
<sub>성능과 비용 수치는 구조를 비교하기 위한 근사값이며 벤더 견적이 아닙니다.</sub>
</div>
