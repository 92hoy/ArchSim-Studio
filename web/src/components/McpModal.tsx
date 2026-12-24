import { useState } from 'react';
import type { ArchSpec, Workload } from '@shared/dsl';
import { Check, Copy, Loader2, Play } from 'lucide-react';
import { callSimulateTool, type McpCallResult } from '../lib/mcp';
import { Sheet } from './ui';

const MCP_TOOLS = [
  { name: 'simulate_architecture', desc: '트래픽과 장애를 넣고 속도, 가용성, 비용 계산' },
  { name: 'verify_architecture_patch', desc: '변경안을 적용해 전후를 비교하고 나빠졌는지 판정' },
  { name: 'parse_and_validate_architecture', desc: '설계도 형식과 7가지 구조 규칙 검사' },
  { name: 'get_preset_architecture', desc: '예시 설계도 3개 가져오기' },
] as const;

/** AI 도구에 붙여 넣을 설정. 펼침 메뉴와 시트가 함께 쓴다. */
export function mcpSetup() {
  const endpoint = `${window.location.origin}/mcp`;
  return {
    endpoint,
    claude: `claude mcp add --transport http archsim-studio ${endpoint}`,
    cursor: JSON.stringify({ mcpServers: { 'archsim-studio': { url: endpoint } } }, null, 2),
  };
}

interface McpModalProps {
  open: boolean;
  spec: ArchSpec;
  workload: Workload;
  killed: string[];
  onClose: () => void;
}

export function McpModal({ open, spec, workload, killed, onClose }: McpModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [calling, setCalling] = useState(false);
  const [result, setResult] = useState<McpCallResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { endpoint: mcpEndpoint, claude: claudeCodeCmd, cursor: cursorConfig } = mcpSetup();

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setCopiedKey(null);
    }
  };

  const tryCall = async () => {
    setCalling(true);
    setError(null);
    setResult(null);
    try {
      setResult(await callSimulateTool({ spec, workload, killed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '알 수 없는 오류');
    } finally {
      setCalling(false);
    }
  };

  const copyRow = (key: string, title: string, text: string, testId?: string) => (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-fg">{title}</h3>
        <button type="button" data-testid={testId} onClick={() => copyText(key, text)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-fg hover:bg-btn-hover">
          {copiedKey === key ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copiedKey === key ? '복사했습니다' : '복사'}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-bg p-3 font-mono text-2xs text-fg">{key === 'endpoint' ? <code data-testid="mcp-endpoint">{text}</code> : text}</pre>
    </div>
  );

  return (
    <Sheet open={open} title="내 AI 도구에 연결하기" description="Claude Code나 Cursor가 이 계산 엔진을 직접 부를 수 있는 MCP 서버입니다." onClose={onClose} testId="mcp-modal" width="max-w-2xl">
      <div className="space-y-5">
        <section className="rounded-lg border border-line bg-panel p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-52 text-sm text-fg">지금 보고 있는 설계도를 MCP 서버로 보내 계산시켜 봅니다.</p>
            <button type="button" data-testid="mcp-try" disabled={calling} onClick={tryCall} aria-busy={calling || undefined} className="btn min-h-[44px]">
              {calling ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              지금 호출해 보기
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-3 text-xs text-bad-fg">
              호출하지 못했습니다. {error}
            </p>
          )}
          {result && (
            <div data-testid="mcp-result" className="mt-3">
              <p className="text-xs text-ok-fg">
                <strong>simulate_architecture</strong>가 {result.ms}ms 만에 답했습니다.
              </p>
              <pre className="mt-1.5 max-h-52 overflow-auto rounded-lg bg-bg p-3 font-mono text-2xs text-fg">{JSON.stringify(result.body, null, 2)}</pre>
            </div>
          )}
        </section>

        {copyRow('claude', 'Claude Code', claudeCodeCmd, 'copy-claude-mcp')}
        {copyRow('cursor', 'Cursor (.cursor/mcp.json)', cursorConfig, 'copy-cursor-mcp')}
        {copyRow('endpoint', '서버 주소', mcpEndpoint)}

        <section>
          <h3 className="text-sm font-bold text-fg">쓸 수 있는 도구 4개</h3>
          <dl className="mt-2 divide-y divide-line border-y border-line">
            {MCP_TOOLS.map((tool) => (
              <div key={tool.name} className="py-2.5">
                <dt className="break-all font-mono text-xs text-lane-svc">{tool.name}</dt>
                <dd className="text-xs text-fg">{tool.desc}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Sheet>
  );
}
