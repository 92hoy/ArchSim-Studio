# ArchSim Studio

아키텍처를 그리고, 트래픽과 장애를 시뮬레이션하고, 승인 후에만 AI 패치를 적용하는 Cloudflare 네이티브 스튜디오.

- 라이브: https://archsim-studio.hoy9209.workers.dev
- Remote MCP: https://archsim-studio.hoy9209.workers.dev/mcp ([클라이언트 설정](mcp/client-configs.md))
- 자매 프로젝트: [KRR Pulse](https://krr-pulse.hoy9209.workers.dev/#/ai) (메시지 브로커 비교 실험실)
- 문서: [아키텍처](docs/architecture.md) · [인수인계](docs/HANDOFF.md)

## 할 수 있는 일

- "캐시가 죽으면 DB가 버틸까?"를 눌러 바로 답 보기
- 말로 설계도 그리기, 부품을 직접 넣고 잇기, 되돌리기
- 부품을 끄거나 사용자를 늘려 응답 속도, 가용성, 월 비용 비교
- AI가 근거를 찾아 고칠 방법을 제안하고, 승인하면 다시 계산해 나빠지면 되돌리기
- 링크나 JSON으로 공유, MCP로 Claude Code와 Cursor에서 호출

## 실행

```sh
npm ci            # Node 22.19+
npm run dev       # UI
npm run typecheck && npm run test && npm run build
uv run --python 3.12 --project evals pytest evals/tests -q
```

성능·비용 수치는 비교용 근사이며 벤더 견적이 아닙니다.
