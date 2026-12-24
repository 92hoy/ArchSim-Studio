import type { ArchSpec } from '@shared/dsl';
import { HIGH_LATENCY_P95_MS, type SimResult } from '@shared/simulator';
import { formatAvailability, formatAvailabilityShort, formatMs, formatMsShort, formatUsd, formatUsdShort } from '../lib/format';
import { useTween } from '../lib/useTween';
import type { ViewportMode } from '../lib/useViewport';
import type { MetricId } from './MetricSheet';
import { Tip } from './ui';

interface KpiHudProps {
  spec: ArchSpec;
  simResult: SimResult;
  /** 바꾸기 전 결과. 값이 달라진 지표에만 이전 값을 함께 보여 준다. */
  before?: SimResult | null;
  /** 이전 값에서 새 값으로 움직일지. 트래픽을 끄는 동안에는 끈다. */
  animate?: boolean;
  viewportMode?: ViewportMode;
  onSelectNode: (nodeId: string) => void;
  onOpenMetric?: (id: MetricId) => void;
}

type KpiTone = 'plain' | 'warn' | 'bad';
const count = (n: number) => `${Math.round(n)}개`;

export function KpiHud({ simResult: r, before = null, animate = false, viewportMode = 'desktop', onSelectNode, onOpenMetric }: KpiHudProps) {
  const compact = viewportMode !== 'desktop';
  const spof = r.spofIds.length;
  const dead = !r.syncAlive;
  const common = { compact, animate };

  return (
    <section aria-label="핵심 지표" data-testid="kpi-hud" data-compact={compact} className={`kpi-hud grid min-w-0 gap-1.5 ${compact ? 'grid-cols-4' : 'grid-cols-2'}`}>
      <Kpi
        {...common}
        id="p95"
        label="응답 속도(p95)"
        value={r.p95Ms}
        was={before?.p95Ms}
        short={formatMsShort}
        exact={formatMs}
        tone={dead || r.p95Ms >= 9_999 ? 'bad' : r.p95Ms >= HIGH_LATENCY_P95_MS ? 'warn' : 'plain'}
        tip="100명 중 95명은 이 시간 안에 응답을 받습니다. 누르면 어느 구간이 느린지 보여줍니다."
        align="start"
        onClick={() => onOpenMetric?.('p95')}
      />
      <Kpi
        {...common}
        id="availability"
        label="가용성"
        value={r.availability}
        was={before?.availability}
        short={formatAvailabilityShort}
        exact={formatAvailability}
        tone={dead || r.availability < 0.99 ? 'bad' : 'plain'}
        tip="서비스가 살아 있을 확률입니다. 99.9%면 한 달에 약 43분 멈출 수 있습니다."
        align={compact ? 'center' : 'end'}
        onClick={() => onOpenMetric?.('availability')}
      />
      <Kpi
        {...common}
        id="spof"
        label="단일 장애점"
        value={spof}
        was={before?.spofIds.length}
        short={count}
        exact={count}
        tone={spof > 0 ? 'warn' : 'plain'}
        tip={spof > 0 ? '하나만 꺼져도 서비스가 멈추는 부품입니다. 누르면 그 부품을 엽니다.' : '하나가 꺼져도 서비스가 멈추지 않습니다.'}
        align={compact ? 'center' : 'start'}
        disabled={spof === 0}
        onClick={() => r.spofIds[0] && onSelectNode(r.spofIds[0])}
      />
      <Kpi
        {...common}
        id="cost"
        label="월 비용"
        value={r.cost.total}
        was={before?.cost.total}
        short={formatUsdShort}
        exact={formatUsd}
        tone="plain"
        tip="서버, 저장 공간, 전송량을 더한 비교용 근사치입니다. 누르면 어디에 얼마가 드는지 보여줍니다."
        align="end"
        onClick={() => onOpenMetric?.('cost')}
      />
    </section>
  );
}

interface KpiProps {
  id: MetricId;
  label: string;
  value: number;
  was?: number;
  short: (v: number) => string;
  exact: (v: number) => string;
  tone: KpiTone;
  tip: string;
  align: 'start' | 'center' | 'end';
  compact: boolean;
  animate: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function Kpi({ id, label, value, was, short, exact, tone, tip, align, compact, animate, disabled, onClick }: KpiProps) {
  const shown = useTween(value, animate);
  const changed = was !== undefined && short(was) !== short(value);
  return (
    <Tip text={tip} side="top" align={align}>
      <button type="button" data-testid={`kpi-${id}`} data-tone={tone} disabled={disabled} onClick={onClick} className="kpi">
        <span className="kpi-label">{label}</span>
        {/* 움직이는 숫자는 숨기고 최종 값만 읽어 준다 */}
        <span className="sr-only">
          {changed && `${exact(was)}에서 `}
          {exact(value)}
        </span>
        {changed && !compact && (
          <span aria-hidden="true" className="kpi-was">
            {short(was)} →
          </span>
        )}
        <span aria-hidden="true" className="kpi-value">
          {short(shown)}
        </span>
      </button>
    </Tip>
  );
}
