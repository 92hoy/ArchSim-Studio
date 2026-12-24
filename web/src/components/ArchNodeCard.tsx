import { memo } from 'react';
import { Handle, type NodeProps, Position, useViewportStore } from '@xyflow/react';
import { ExternalLink, Power, RotateCcw } from 'lucide-react';
import { nodeStatus } from '../lib/flow';
import { type ArchFlowNode, getZoomTier, type ZoomTier } from '../lib/layout';
import { KRR_PULSE_URL } from '../lib/links';
import { useSceneValue } from './canvasScene';
import { type CardSize, NodeCardView } from './NodeCardView';

const zoomTierSelector = (state: { transform: [number, number, number] }): ZoomTier => getZoomTier(state.transform[2]);
const CARD_SIZE: Record<ZoomTier, CardSize> = { detailed: 'sm', 'compact-md': 'md', 'compact-lg': 'lg' };

function ArchNodeCardInner({ data, selected }: NodeProps<ArchFlowNode>) {
  const zoomTier = useViewportStore(zoomTierSelector);
  const { archNode, metrics, direction, delayMs, flash, onToggleKill, onSelect } = data;
  const faded = useSceneValue((s) => s.nodeFaded(archNode.id));
  const isTB = direction === 'TB';
  const isKilled = metrics.killed;
  const KillIcon = isKilled ? RotateCcw : Power;

  return (
    <>
      <div
        data-testid={`arch-node-${archNode.id}`}
        data-node-type={archNode.type}
        data-zoom-tier={zoomTier}
        data-killed={isKilled ? 'true' : 'false'}
        data-down={metrics.down ? 'true' : 'false'}
        data-overloaded={nodeStatus(metrics) === 'hot' ? 'true' : 'false'}
        onClick={() => onSelect(archNode.id)}
        className={faded ? 'fade-target faded' : 'fade-target'}
      >
        <NodeCardView node={archNode} metrics={metrics} size={CARD_SIZE[zoomTier]} selected={selected} flash={flash} delayMs={delayMs} nameTestId={`arch-node-label-${archNode.id}`} />
        <Handle type="target" position={isTB ? Position.Top : Position.Left} />
        <Handle type="source" position={isTB ? Position.Bottom : Position.Right} />
      </div>
      {archNode.type !== 'client' && (
        <button
          type="button"
          data-testid={`node-kill-btn-${archNode.id}`}
          data-direction={direction}
          onClick={() => onToggleKill(archNode.id)}
          aria-label={`${archNode.label} ${isKilled ? '켜기' : '끄기'}`}
          className={`node-kill nodrag nopan btn ${isKilled ? 'btn-revive' : 'btn-danger'}`}
        >
          <KillIcon aria-hidden="true" />
          {isKilled ? '켜기' : '끄기'}
        </button>
      )}
      {archNode.type === 'mq' && (
        <a
          href={KRR_PULSE_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`krr-pulse-node-${archNode.id}`}
          data-size={CARD_SIZE[zoomTier]}
          aria-label={`KRR Pulse에서 실험, ${archNode.label}, 새 탭`}
          className="krr-link node-krr nodrag nopan"
        >
          {isTB || zoomTier === 'compact-lg' ? 'KRR Pulse' : 'KRR Pulse에서 실험'}
          {!isTB && <ExternalLink aria-hidden="true" />}
        </a>
      )}
    </>
  );
}

export const ArchNodeCard = memo(ArchNodeCardInner);
