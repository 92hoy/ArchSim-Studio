import { type FocusEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { KRR_PULSE_URL, type ArchSpec } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { ExternalLink } from 'lucide-react';
import { FlowPath } from '../components/FlowPath';
import { type CardSize, NodeCardView, nodeSummary } from '../components/NodeCardView';
import { edgeFlows, neighborsOf, WAVE_MS } from '../lib/flow';
import { CARD_H, CARD_W, computeLaneLayout, type LaneDirection, LANES, roundedPath, routeEdge, routeLength, routeMiddle } from '../lib/lanes';

/** 이보다 좁으면 칸을 위에서 아래로 쌓는다. */
const LR_MIN_WIDTH = 800;
/** 소개와 설계도가 위아래로 놓이는 폭. `landing.css`의 미디어 쿼리와 같다. */
const STACKED_MAX = 820;

function draw(spec: ArchSpec, direction: LaneDirection) {
  const layout = computeLaneLayout(spec, direction);
  const wires = spec.edges.map((e) => {
    const { points } = routeEdge(layout, layout.positions, spec, e);
    return { d: roundedPath(points), length: routeLength(points), middle: routeMiddle(points) };
  });
  return { layout, wires };
}

/** 이름이 화면에서 11px 이상이 되는 카드 단계 */
const cardSize = (scale: number): CardSize => (scale < 0.56 ? 'lg' : scale < 0.85 ? 'md' : 'sm');

function focusVisible(e: FocusEvent<HTMLElement>): boolean {
  try {
    return e.currentTarget.matches(':focus-visible');
  } catch {
    return true;
  }
}

/** React Flow 없이 HTML 카드와 SVG 선으로 그린 설계도. 부품을 누르면 `onToggle`을 부른다. */
export function Blueprint({ spec, result, hops, onToggle }: { spec: ArchSpec; result: SimResult; hops: Record<string, number>; onToggle: (id: string) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 1090, h: 0, stacked: false });
  const [active, setActive] = useState<string | null>(null);
  const [offscreen, setOffscreen] = useState(false);
  const [drawings] = useState(() => ({ LR: draw(spec, 'LR'), TB: draw(spec, 'TB') }));

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const next = { w: el.clientWidth || window.innerWidth, h: el.clientHeight, stacked: window.innerWidth <= STACKED_MAX };
      setBox((b) => (b.w === next.w && b.h === next.h && b.stacked === next.stacked ? b : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setOffscreen(!entry!.isIntersecting), { rootMargin: '-60px 0px 0px' });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);

  const lr = box.w >= LR_MIN_WIDTH;
  const { layout, wires } = drawings[lr ? 'LR' : 'TB'];
  const fitHeight = box.stacked || !box.h ? Infinity : box.h / layout.height;
  const k = Math.min(1.35, box.w / layout.width, fitHeight);
  const height = box.stacked ? layout.height * k : Math.max(box.h, layout.height * k);
  const left = (box.w - layout.width * k) / 2;
  const top = lr ? Math.min(110 * k, (height - layout.height * k) / 2) : 0;

  const size = cardSize(k);
  const near = active ? neighborsOf(spec, active) : null;
  const metrics = new Map(result.nodes.map((n) => [n.id, n]));
  const flows = edgeFlows(spec, result, active);
  const wait = (id: string) => (hops[id] ?? 0) * WAVE_MS;
  const fade = (on: boolean) => `fade-target ${on ? 'faded' : ''}`;

  return (
    <div ref={ref} role="group" aria-label="커머스 설계도" aria-describedby="ld-bp-help" data-testid="landing-blueprint" data-direction={layout.direction} data-interacting={offscreen || undefined} className="ld-canvas" style={box.stacked ? { height } : undefined}>
      <p id="ld-bp-help" className="sr-only">
        부품을 누르면 꺼지고 다시 누르면 켜집니다.
      </p>
      {LANES.map((lane, i) => {
        // 남는 자리는 첫 칸과 마지막 칸이 채워 바탕이 비지 않게 한다.
        const frame = layout.lanes[i]!;
        const origin = lr ? left : 0;
        const from = i === 0 ? 0 : origin + frame.start * k;
        const to = i === LANES.length - 1 ? (lr ? box.w : height) : origin + (frame.start + frame.size) * k;
        return (
          <div key={lane.id} className={`lane ld-lane tone-${lane.tone}`} data-even={i % 2 === 1} data-direction={layout.direction} style={lr ? { left: from, width: to - from, top: 0, bottom: 0 } : { top: from, height: to - from, left: 0, right: 0 }}>
            <p className="lane-title">{lane.title}</p>
            {lr && <p className="lane-desc">{lane.description}</p>}
          </div>
        );
      })}
      <div className="ld-stage" style={{ width: layout.width, height: layout.height, transform: `translate(${left}px, ${top}px) scale(${k})` }}>
        <svg width={layout.width} height={layout.height} aria-hidden="true">
          {flows.map((flow, i) => {
            const wire = wires[i]!;
            return (
              <g key={flow.id} data-edge={flow.id} className={fade(active !== null && flow.source !== active && flow.target !== active)}>
                <FlowPath flow={flow} d={wire.d} length={wire.length} middle={wire.middle} delayMs={Math.max(wait(flow.source), wait(flow.target))} />
              </g>
            );
          })}
        </svg>
        {spec.nodes.map((node) => {
          const p = layout.positions[node.id]!;
          const m = metrics.get(node.id)!;
          const faded = near !== null && !near.has(node.id);
          const fixed = node.type === 'client';
          return (
            <div key={node.id} className={fade(faded)}>
              <button
                type="button"
                data-testid={`landing-node-${node.id}`}
                aria-label={nodeSummary(node, m)}
                aria-disabled={fixed || undefined}
                className="ld-node"
                style={{ left: p.x, top: p.y, width: CARD_W, height: CARD_H }}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(node.id)}
                onPointerLeave={() => setActive(null)}
                onFocus={(e) => focusVisible(e) && setActive(node.id)}
                onBlur={() => setActive(null)}
                onClick={() => {
                  if (fixed) return;
                  // 번지는 모습이 흐려진 채로 지나가지 않게 한다.
                  setActive(null);
                  onToggle(node.id);
                }}
              >
                <NodeCardView node={node} metrics={m} size={size} delayMs={wait(node.id)} />
              </button>
              {node.type === 'mq' && (
                <a className="krr-link ld-krr" href={KRR_PULSE_URL} target="_blank" rel="noopener noreferrer" aria-label="KRR Pulse에서 실험, 새 탭에서 열림" style={{ left: p.x + 2, top: p.y + CARD_H + 2, transform: `scale(${1 / k})` }}>
                  {lr ? 'KRR Pulse에서 실험' : 'KRR Pulse'}
                  {lr && <ExternalLink aria-hidden="true" />}
                </a>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
