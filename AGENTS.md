# ArchSim Studio — 공용 에이전트 규칙

## 1. 영구 0원 Cloudflare 제약
- Cloudflare Workers Free(Static Assets, KV, D1, Vectorize, Cache API), Gemini API Free Tier, GitHub Actions Public만 사용한다.
- 유료 SDK·유료 플랜·카드 등록이 필요한 서비스 금지. 한도 초과 시 과금 대신 429/캐시/Fail-Closed로 처리한다.

## 2. `shared/` 단일 Zod SSOT
- DSL·패치·API 계약 스키마는 `shared/`에만 정의한다. 다른 폴더에서 재정의·복제 금지(Python 포함: `shared/cli.ts` 브리지를 호출).
- import 별칭은 `@shared/*`. LLM은 토폴로지·티어·레플리카만 생성하고 모든 수치는 `shared/simulator`가 계산한다.

## 3. 워크트리 쓰기 격리
- 각 워커는 담당 폴더와 `docs/dev-log/<wt>.md`만 수정한다.
- `docs/HANDOFF.md`, `docs/architecture.md`, `shared/`, 루트 설정(`package.json` 등)은 코디네이터만 수정한다. 변경이 필요하면 dev-log에 요청을 남긴다.

| WT | 브랜치 | 담당 폴더 |
|---|---|---|
| WT-A | `feat/worker-mcp-harness` | `worker/` `mcp/` `harness/` `scripts/` |
| WT-B | `feat/canvas-ui` | `web/` |
| WT-C | `feat/python-evals` | `evals/` `.github/workflows/offline-eval.yml` |

## 4. 비대화형 CLI 강제
- `CI=true`, `--yes`, `git --no-pager`. 프롬프트·에디터·watch 모드 금지.
- Node 22.19+ 필수(`.node-version`), Python 3.11+ 필수(`uv run --python 3.12`).
- 비밀값은 출력·커밋 금지. `.dev.vars` 또는 Workers Secret만 사용한다.

## 5. 완료 기준
- `npm run typecheck`, `npm run test`, `npm run build`가 실제로 통과해야 완료다. 실패는 숨기지 말고 dev-log에 기록한다.
