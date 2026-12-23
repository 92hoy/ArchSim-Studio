import type { ArchSpec, Workload } from '@shared/dsl';

export interface McpCallResult {
  ms: number;
  body: unknown;
}

/** 외부 AI 에이전트가 보내는 것과 똑같은 JSON-RPC 요청을 화면에서 직접 보낸다. */
export async function callSimulateTool(args: { spec: ArchSpec; workload: Workload; killed: string[] }): Promise<McpCallResult> {
  const started = performance.now();
  const res = await fetch('/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'simulate_architecture', arguments: args } }),
  });
  const ms = Math.round(performance.now() - started);
  const json = (await res.json().catch(() => null)) as { result?: { structuredContent?: unknown; isError?: boolean }; error?: { message?: string } } | null;
  if (!res.ok || !json || json.error || json.result?.isError) throw new Error(json?.error?.message ?? `서버 응답 ${res.status}`);
  return { ms, body: json.result?.structuredContent ?? json.result };
}
