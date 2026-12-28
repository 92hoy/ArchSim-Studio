import type { CSSProperties } from 'react';
import type { ArchNode } from '@shared/dsl';
import type { NodeMetrics } from '@shared/simulator';
import { nodeStatus } from '../lib/flow';
import { MQ_ENGINE_LABELS, NODE_TYPE_LABELS, TIER_LABELS } from '../lib/format';
import { NODE_TONE } from '../lib/lanes';
import { NodeTypeIcon } from './NodeTypeIcon';

export type CardSize = 'sm' | 'md' | 'lg';
const CELLS = Array.from({ length: 20 }, (_, i) => i);

/** 종류 자리에 적는 말. 이름과 같은 말을 되풀이하지 않는다. */
export function nodeKindLabel(node: ArchNode): string {
  if (node.type === 'client') return '사용자';
  if (node.type === 'mq') return MQ_ENGINE_LABELS[node.meta.engine];
  const kind = NODE_TYPE_LABELS[node.type];
  if (kind !== node.label) return kind;
  return node.type === 'cdn' ? '콘텐츠 전송' : `${TIER_LABELS[node.tier]} ${node.replicas}대`;
}

export function nodeValueLabel(node: ArchNode, m: NodeMetrics): string {
  const status = nodeStatus(m);
  if (status === 'off') return '꺼짐';
  if (status === 'down') return '멈춤';
  return node.type === 'client' ? '' : `${Math.round(m.utilization * 100).toLocaleString('ko-KR')}%`;
}

/** 스크린 리더가 읽는 한 줄 */
export function nodeSummary(node: ArchNode, m: NodeMetrics): string {
  const status = nodeStatus(m);
  const value = nodeValueLabel(node, m);
  const state = status === 'off' || status === 'down' ? value : status === 'hot' ? `과부하 ${value}` : value && `사용률 ${value}`;
  return [node.label, nodeKindLabel(node), state, m.spof && status !== 'off' && status !== 'down' && '단일 장애점'].filter(Boolean).join(', ');
}

/**
 * 부품 카드의 겉모습. 상호작용과 React Flow는 바깥에서 붙인다.
 * size는 확대 배율에 따라 고른다: sm(13px 이름), md(20px), lg(32px).
 */
export function NodeCardView({ node, metrics, size = 'sm', selected = false, flash = false, delayMs = 0, nameTestId }: { node: ArchNode; metrics: NodeMetrics; size?: CardSize; selected?: boolean; flash?: boolean; delayMs?: number; nameTestId?: string }) {
  const status = nodeStatus(metrics);
  const value = nodeValueLabel(node, metrics);
  const dead = status === 'off' || status === 'down';
  const spof = metrics.spof && !dead;
  const alert = dead || status === 'hot';
  const lit = dead || node.type === 'client' || metrics.utilization <= 0 ? 0 : Math.max(1, Math.round(Math.min(1, metrics.utilization) * 20));

  return (
    <div className={`node-card tone-${NODE_TONE[node.type]}`} data-status={status} data-size={size} data-alert={alert} data-selected={selected} data-flash={flash || undefined} style={{ '--w': `${delayMs}ms` } as CSSProperties}>
      <div className="node-head">
        {size === 'sm' && (
          <span className="type-chip">
            <NodeTypeIcon type={node.type} className="h-4 w-4" />
          </span>
        )}
        <span className="node-name" title={node.label} data-testid={nameTestId}>
          {node.label}
        </span>
        {size !== 'lg' && <span className="node-led" />}
      </div>
      {size === 'lg' ? (
        alert && (
          <div className="node-sub">
            <span className="node-value">{value}</span>
          </div>
        )
      ) : (
        <>
          <div className="node-sub">
            <span className={spof ? 'fg-warn' : undefined}>{spof ? '단일 장애점' : nodeKindLabel(node)}</span>
            <span className="node-value">{value}</span>
          </div>
          <div className="node-meter" aria-hidden="true">
            {CELLS.map((i) => (
              <i key={i} data-on={i < lit || undefined} style={{ '--i': i } as CSSProperties} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
