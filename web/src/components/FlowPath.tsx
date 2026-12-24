import { type CSSProperties, memo } from 'react';
import { type EdgeFlow, flowPhase, flowSeconds } from '../lib/flow';
import type { Point } from '../lib/lanes';

/** 선 하나의 겉모습. 색과 움직임은 `index.css`의 `.flow`가 정한다. svg 안에서 쓴다. */
export const FlowPath = memo(function FlowPath({ flow, d, length, middle, delayMs = 0 }: { flow: Pick<EdgeFlow, 'id' | 'kind' | 'state' | 'critical' | 'tps' | 'beam'>; d: string; length: number; middle: Point; delayMs?: number }) {
  const beam = flow.kind === 'sync' && flow.beam && flow.state !== 'cut';
  const style = { '--n': Math.round(length), '--t': `${flowSeconds(flow, length)}s`, '--o': `${flowPhase(flow.id)}s`, '--w': `${delayMs}ms` } as CSSProperties;
  return (
    <g className="flow" data-kind={flow.kind} data-state={flow.state} data-critical={flow.critical} style={style}>
      <path className="flow-line" d={d} />
      {beam && flow.state === 'flow' && <path className="flow-back" d={d} />}
      {beam && <path className="flow-go" d={d} />}
      {flow.state === 'cut' && (
        <>
          <circle className="flow-x-bg" cx={middle.x} cy={middle.y} r={9} />
          <path className="flow-x" d={`M${middle.x - 4} ${middle.y - 4}l8 8m0-8-8 8`} />
        </>
      )}
    </g>
  );
});

const LEGEND = [
  { id: 'sync', text: '동기: 답이 돌아올 때까지 기다림' },
  { id: 'async', text: '비동기: 맡기고 기다리지 않음' },
  { id: 'main', text: '가장 오래 걸리는 경로' },
] as const;

/** 선 범례. 대문과 스튜디오가 함께 쓴다. */
export function FlowLegend({ className = '' }: { className?: string }) {
  return (
    <ul aria-label="선 범례" className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-mute ${className}`}>
      {LEGEND.map((l) => (
        <li key={l.id} className="inline-flex items-center gap-2 whitespace-nowrap">
          <svg viewBox="0 0 36 10" width="36" height="10" aria-hidden="true">
            <path d="M0 5h36" className={l.id === 'async' ? 'stroke-wire-async' : l.id === 'main' ? 'stroke-wire-main' : 'stroke-wire'} strokeWidth={l.id === 'main' ? 2.25 : 1.5} strokeDasharray={l.id === 'async' ? '5 5' : undefined} />
            {l.id === 'sync' && (
              <>
                <path d="M6 5h10" className="stroke-beam" strokeWidth={2.5} />
                <path d="M22 5h8" className="stroke-beam-back" strokeWidth={2.5} />
              </>
            )}
          </svg>
          {l.text}
        </li>
      ))}
    </ul>
  );
}
