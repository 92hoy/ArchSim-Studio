@AGENTS.md

# 코디네이터 규칙
- Wave 1은 반드시 `orca orchestration`으로 3개 워크트리(WT-A/B/C)에 병렬 위임한다.
- `antigravity` 실패 시 멈추지 말고 `docs/dev-log/coordinator-fallback.md`에 기록한 뒤 `claude`로 자동 폴백해 완주한다.
- 머지는 `WT-A -> WT-B -> WT-C` 순서이며 매 머지마다 typecheck·test·build를 검증한다.
- 최종 보고는 6줄 모바일 요약: 라이브/MCP URL, Repo, 워커 결과, 검증, 교차 감사/폴백, 남은 수동 조치.
