import type { ArchSpec } from '@shared/dsl';
import { HIGH_LATENCY_P95_MS, type SimResult } from '@shared/simulator';
import { formatAvailability, formatMs, formatUsd } from '../lib/format';
import type { ViewportMode } from '../lib/useViewport';
import type { MetricId } from './MetricSheet';
import { Tip } from './ui';

interface KpiHudProps {
  spec: ArchSpec;
  simResult: SimResult;
  viewportMode?: ViewportMode;
  onSelectNode: (nodeId: string) => void;
  onOpenMetric?: (id: MetricId) => void;
}

export function KpiHud({ simResult, viewportMode = 'desktop', onSelectNode, onOpenMetric }: KpiHudProps) {
  const spofCount = simResult.spofIds.length;
  const availCritical = !simResult.syncAlive || simResult.availability < 0.99;
  const p95Critical = simResult.p95Ms >= HIGH_LATENCY_P95_MS;
  const compact = viewportMode !== 'desktop';

  const items: { id: MetricId; label: string; value: string; tip: string; tone: 'plain' | 'warn' | 'bad'; onClick: () => void; disabled?: boolean }[] = [
    {
      id: 'p95',
      label: '응답 속도',
      value: formatMs(simResult.p95Ms),
      tip: 'p95. 100명 중 95명은 이 시간 안에 응답을 받습니다. 누르면 어느 구간이 느린지 보여줍니다.',
      tone: p95Critical ? 'warn' : 'plain',
      onClick: () => onOpenMetric?.('p95'),
    },
    {
      id: 'availability',
      label: !simResult.syncAlive ? '가용성 단절' : simResult.maxUtilization >= 1 ? '가용성 부족' : '가용성 정상',
      value: formatAvailability(simResult.availability),
      tip: '서비스가 살아 있을 확률입니다. 99.9%면 한 달에 약 43분 멈출 수 있습니다.',
      tone: availCritical ? 'bad' : 'plain',
      onClick: () => onOpenMetric?.('availability'),
    },
    {
      id: 'spof',
      label: '단일 장애점',
      value: `${spofCount}개`,
      tip: spofCount > 0 ? '하나만 꺼져도 서비스가 멈추는 부품입니다(SPOF). 누르면 그 부품을 엽니다.' : '하나가 꺼져도 서비스가 멈추지 않습니다.',
      tone: spofCount > 0 ? 'warn' : 'plain',
      onClick: () => {
        const first = simResult.spofIds[0];
        if (first) onSelectNode(first);
      },
      disabled: spofCount === 0,
    },
    {
      id: 'cost',
      label: '월 비용',
      value: formatUsd(simResult.cost.total),
      tip: '서버, 저장 공간, 전송량을 더한 비교용 근사치입니다. 누르면 어디에 얼마가 드는지 보여줍니다.',
      tone: 'plain',
      onClick: () => onOpenMetric?.('cost'),
    },
  ];

  return (
    <section aria-label="핵심 지표" data-testid="kpi-hud" className="grid min-w-0 grid-cols-4 gap-1.5 lg:gap-2">
      {items.map((it, i) => (
        <Tip key={it.id} text={it.tip} side="top" align={i === 0 ? 'start' : i === 3 ? 'end' : 'center'}>
          <button
            type="button"
            data-testid={`kpi-${it.id}`}
            disabled={it.disabled}
            onClick={it.onClick}
            className={`flex min-h-[48px] w-full min-w-0 flex-col justify-center rounded-lg border text-left enabled:hover:bg-raised disabled:cursor-default ${compact ? 'px-2 py-1' : 'px-3 py-1.5'} ${
              it.tone === 'warn' ? 'border-amber-500 bg-amber-400/10' : it.tone === 'bad' ? 'border-pencil bg-pencil/15' : 'border-slate-800 bg-panel'
            }`}
          >
            <span className="truncate text-2xs text-slate-300">{it.label}</span>
            <span className={`truncate font-bold tabular-nums ${compact ? 'text-sm' : 'text-base'} leading-tight ${it.tone === 'warn' ? 'text-chalk' : it.tone === 'bad' ? 'text-pencil' : 'text-slate-50'}`}>{it.value}</span>
          </button>
        </Tip>
      ))}
    </section>
  );
}
