# ArchSim Studio

아키텍처를 그리고, 트래픽과 장애를 시뮬레이션하고, 승인 후에만 AI 패치를 적용하는 Cloudflare 네이티브 스튜디오.

- 라이브: https://archsim-studio.hoy9209.workers.dev
- Remote MCP: https://archsim-studio.hoy9209.workers.dev/mcp ([클라이언트 설정](mcp/client-configs.md))
- 문서: [아키텍처](docs/architecture.md) · [인수인계](docs/HANDOFF.md)

```sh
npm ci            # Node 22.19+
npm run dev       # UI
npm run typecheck && npm run test && npm run build
uv run --python 3.12 --project evals pytest evals/tests -q
```

성능·비용 수치는 비교용 근사이며 벤더 견적이 아닙니다.
