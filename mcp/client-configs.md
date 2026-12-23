# ArchSim MCP 연결

엔드포인트: `https://archsim-studio.hoy9209.workers.dev/mcp`

- 전송: Streamable HTTP. 인증은 없고, Tool 4개는 모두 읽기 전용이다.
- 지원 버전: `2026-07-28`, `2025-11-25`, `2025-06-18`

## Claude Code

```sh
claude mcp add --transport http archsim https://archsim-studio.hoy9209.workers.dev/mcp
```

프로젝트에서 공유하려면 `.mcp.json`에 둔다. `type`이 없으면 stdio 서버로 해석된다.

```json
{ "mcpServers": { "archsim": { "type": "http", "url": "https://archsim-studio.hoy9209.workers.dev/mcp" } } }
```

## Claude Desktop

설정 → Connectors → Add custom connector에 엔드포인트 URL을 입력한다.

## Cursor

`~/.cursor/mcp.json` 또는 프로젝트의 `.cursor/mcp.json`:

```json
{ "mcpServers": { "archsim": { "url": "https://archsim-studio.hoy9209.workers.dev/mcp" } } }
```

## VS Code

`.vscode/mcp.json`:

```json
{ "servers": { "archsim": { "type": "http", "url": "https://archsim-studio.hoy9209.workers.dev/mcp" } } }
```

## Gemini CLI

```sh
gemini mcp add --transport http archsim https://archsim-studio.hoy9209.workers.dev/mcp
```

또는 `~/.gemini/settings.json`:

```json
{ "mcpServers": { "archsim": { "httpUrl": "https://archsim-studio.hoy9209.workers.dev/mcp" } } }
```

## 동작 확인

```sh
curl -s https://archsim-studio.hoy9209.workers.dev/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
