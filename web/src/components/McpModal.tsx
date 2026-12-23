import { useEffect, useState } from 'react';
import { Check, Copy, Plug, X } from 'lucide-react';

interface McpModalProps {
  open: boolean;
  onClose: () => void;
}

const MCP_TOOLS = [
  { name: 'parse_and_validate_architecture', desc: 'DSL Zod 스키마 + 7대 불변식 검증' },
  { name: 'simulate_architecture', desc: '결정론적 TPS·p95·가용성·SPOF·비용 시뮬레이션' },
  { name: 'verify_architecture_patch', desc: '패치 적용 및 회귀 가드 DeltaReport 검증' },
  { name: 'get_preset_architecture', desc: '내장 3종 프리셋 아키텍처 조회' },
] as const;

export function McpModal({ open, onClose }: McpModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const mcpEndpoint = `${window.location.origin}/mcp`;

  const claudeCodeCmd = `claude mcp add --transport http archsim-studio ${mcpEndpoint}`;
  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        'archsim-studio': {
          url: mcpEndpoint,
        },
      },
    },
    null,
    2,
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
      setCopiedKey(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-modal-title"
      data-testid="mcp-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0f1621] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 id="mcp-modal-title" className="text-sm font-bold text-slate-100">
              Remote MCP 서버 연결
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="MCP 연결 모달 닫기"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-xs text-slate-400">
          Streamable HTTP (JSON-RPC 2.0, stateless) 엔드포인트로 외부 AI 코딩 에이전트에서 ArchSim 검증·시뮬레이터 도구를 직접 호출할 수 있습니다.
        </p>

        {/* Endpoint */}
        <div className="mt-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">엔드포인트 URL</div>
          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#090d13] p-2">
            <code data-testid="mcp-endpoint" className="min-w-0 flex-1 truncate px-1.5 font-mono text-xs text-emerald-300">
              {mcpEndpoint}
            </code>
            <button
              type="button"
              onClick={() => copyText('endpoint', mcpEndpoint)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-100 hover:border-sky-500/60"
            >
              {copiedKey === 'endpoint' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'endpoint' ? '복사됨' : 'URL 복사'}</span>
            </button>
          </div>
        </div>

        {/* Claude Code Snippet */}
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">Claude Code CLI</span>
            <button
              type="button"
              data-testid="copy-claude-mcp"
              onClick={() => copyText('claude', claudeCodeCmd)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/60"
            >
              {copiedKey === 'claude' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'claude' ? '복사됨' : '설정 복사'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-[#090d13] p-3 font-mono text-[11px] text-sky-200">
            {claudeCodeCmd}
          </pre>
        </div>

        {/* Cursor / Generic MCP JSON */}
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">Cursor / 공용 MCP 설정 (.cursor/mcp.json)</span>
            <button
              type="button"
              data-testid="copy-cursor-mcp"
              onClick={() => copyText('cursor', cursorConfig)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/60"
            >
              {copiedKey === 'cursor' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'cursor' ? '복사됨' : 'JSON 복사'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-[#090d13] p-3 font-mono text-[11px] text-slate-200">
            {cursorConfig}
          </pre>
        </div>

        {/* Exposed Tools */}
        <div className="mt-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">제공 도구 (4종)</div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {MCP_TOOLS.map((tool) => (
              <div key={tool.name} className="rounded-xl border border-slate-800 bg-[#0b111a] p-2.5">
                <div className="truncate font-mono text-[11px] font-semibold text-sky-300">{tool.name}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{tool.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
