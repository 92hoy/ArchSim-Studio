import { EVAL_GATES, RAG_MIN_SIMILARITY } from '@shared/api/contracts';
import { ExternalLink } from 'lucide-react';
import { GITHUB_URL, KRR_PULSE_URL, sourceUrl } from '../lib/links';
import { Sheet } from './ui';

const ROLES = [
  { who: 'AI', does: '설계도의 구조와 고칠 방법을 제안합니다.', limit: '숫자는 만들지 못합니다. 응답 속도나 비용을 지어낼 통로가 없습니다.' },
  { who: '계산 엔진', does: '트래픽, 지연, 가용성, 비용을 계산합니다.', limit: '같은 설계도에는 언제나 같은 답을 냅니다.' },
  { who: '사람', does: 'AI의 제안을 보고 승인하거나 거절합니다.', limit: '승인 전에는 설계도가 바뀌지 않습니다.' },
];

const FLOW = [
  { title: '진단', body: '계산 엔진이 약한 곳을 찾습니다.' },
  { title: '근거 찾기', body: `설계 패턴 25개에서 비슷한 사례를 검색합니다. 유사도가 ${RAG_MIN_SIMILARITY} 미만이면 추측하지 않고 멈춥니다.` },
  { title: '제안과 승인', body: '고치기 전과 후를 계산해 보여주고, 한 번만 쓸 수 있는 승인을 받습니다.' },
  { title: '다시 계산', body: '적용한 설계를 다시 시뮬레이션합니다. 더 나빠졌으면 원래대로 되돌리고 다른 방법을 찾습니다.' },
];

const EVIDENCE = [
  { label: '스키마 하나로 AI, 검증, 화면, MCP를 묶기', path: 'shared/dsl/schema.ts' },
  { label: '숫자를 계산하는 엔진', path: 'shared/simulator/simulate.ts' },
  { label: '승인과 되돌리기를 다루는 하네스', path: 'harness' },
  { label: '외부 AI가 쓰는 MCP 서버', path: 'mcp/server.ts' },
  { label: 'Python 평가와 AI 채점', path: 'evals' },
];

const linkClass = 'flex min-h-[44px] items-center justify-between gap-3 rounded-lg px-2 text-sm text-slate-100 hover:bg-raised';

export function HowItWorksSheet({ open, onClose, onOpenEval, onOpenMcp }: { open: boolean; onClose: () => void; onOpenEval: () => void; onOpenMcp: () => void }) {
  return (
    <Sheet open={open} title="AI를 믿을 수 있게 만든 방법" description="AI가 할 일과 하지 못하게 막은 일을 나눴습니다." onClose={onClose} testId="how-sheet" width="max-w-2xl">
      <div className="space-y-6">
        <dl className="divide-y divide-slate-800 border-y border-slate-800">
          {ROLES.map((r) => (
            <div key={r.who} className="grid gap-1 py-3 sm:grid-cols-[96px_1fr] sm:gap-4">
              <dt className="text-sm font-bold text-chalk">{r.who}</dt>
              <dd className="text-sm text-slate-100">
                {r.does} <span className="text-slate-300">{r.limit}</span>
              </dd>
            </div>
          ))}
        </dl>

        <section>
          <h3 className="text-sm font-bold text-slate-50">AI 자동 개선이 도는 순서</h3>
          <ol className="mt-3 space-y-3">
            {FLOW.map((f, i) => (
              <li key={f.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper text-xs font-bold text-ink">{i + 1}</span>
                <p className="text-sm text-slate-300">
                  <strong className="text-slate-50">{f.title}</strong> {f.body}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h3 className="text-sm font-bold text-slate-50">직접 확인하기</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={onOpenEval} className="rounded-lg border border-slate-700 p-3 text-left hover:bg-raised">
              <span className="block text-sm font-bold text-slate-50">AI 평가 결과</span>
              <span className="text-xs text-slate-300">
                28개 시험 문제로 자동 채점합니다. 지어낸 비율이 {EVAL_GATES.hallucinationRate * 100}%를 넘으면 실패입니다.
              </span>
            </button>
            <button type="button" onClick={onOpenMcp} className="rounded-lg border border-slate-700 p-3 text-left hover:bg-raised">
              <span className="block text-sm font-bold text-slate-50">MCP 서버 호출해 보기</span>
              <span className="text-xs text-slate-300">Claude나 Cursor가 쓰는 도구를 지금 화면의 설계도로 실행합니다.</span>
            </button>
          </div>
          <ul className="mt-2">
            {EVIDENCE.map((e) => (
              <li key={e.path}>
                <a className={linkClass} href={e.path.includes('.') ? sourceUrl(e.path) : `${GITHUB_URL}/tree/main/${e.path}`} target="_blank" rel="noopener noreferrer">
                  {e.label}
                  <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" aria-label="GitHub에서 열림" />
                </a>
              </li>
            ))}
            <li>
              <a className={linkClass} href={KRR_PULSE_URL} target="_blank" rel="noopener noreferrer">
                메시지 큐만 더 깊게 다룬 자매 프로젝트 KRR Pulse
                <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" aria-label="새 탭에서 열림" />
              </a>
            </li>
          </ul>
        </section>
      </div>
    </Sheet>
  );
}
