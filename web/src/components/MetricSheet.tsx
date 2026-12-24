import type { ArchSpec } from '@shared/dsl';
import { HIGH_LATENCY_P95_MS, type SimResult } from '@shared/simulator';
import { formatAvailability, formatMs, formatUsd, TIER_LABELS } from '../lib/format';
import { sourceUrl } from '../lib/links';
import { Sheet } from './ui';

export type MetricId = 'p95' | 'availability' | 'spof' | 'cost';

interface MetricSheetProps {
  metric: MetricId | null;
  spec: ArchSpec;
  result: SimResult;
  onClose: () => void;
  onSelectNode: (id: string) => void;
}

interface Row {
  key: string;
  label: string;
  value: string;
  share: number;
  nodeId?: string;
}

export function MetricSheet({ metric, spec, result, onClose, onSelectNode }: MetricSheetProps) {
  if (!metric || metric === 'spof') return null;
  const label = (id: string) => spec.nodes.find((n) => n.id === id)?.label ?? id;
  const metricOf = (id: string) => result.nodes.find((n) => n.id === id);

  let title = '';
  let lead = '';
  let formula = '';
  let rows: Row[] = [];
  if (metric === 'p95') {
    const path = result.criticalPath.map((id) => ({ id, ms: metricOf(id)?.latencyMs ?? 0 })).filter((x) => x.ms > 0);
    const max = Math.max(...path.map((x) => x.ms), 1);
    title = `응답 속도 ${formatMs(result.p95Ms)}`;
    lead = result.syncAlive ? '가장 오래 걸리는 동기 경로입니다. 막대가 긴 곳부터 줄이면 빨라집니다.' : '요청 경로가 끊겨 응답하지 못합니다. 한계값인 10,000ms로 표시합니다.';
    formula = `구간별 평균 대기 시간(M/M/1)을 더한 뒤 ln(20)을 곱해 p95를 구합니다. ${HIGH_LATENCY_P95_MS}ms 이상이면 느린 것으로 봅니다.`;
    rows = path.map((x) => ({ key: x.id, nodeId: x.id, label: label(x.id), value: formatMs(x.ms), share: x.ms / max }));
  } else if (metric === 'availability') {
    title = `가용성 ${formatAvailability(result.availability)}`;
    const minutes = (1 - result.availability) * 30 * 24 * 60;
    lead = result.syncAlive ? `한 달에 약 ${minutes < 1 ? '1분 미만' : `${Math.round(minutes).toLocaleString('ko-KR')}분`} 멈출 수 있습니다. 막대가 긴 부품이 가장 약한 고리입니다.` : '필수 부품이 꺼져 모든 요청이 실패합니다.';
    formula = '부품 하나의 고장 확률을 대수만큼 곱해 줄이고, 꼭 거쳐야 하는 부품끼리는 곱합니다. 캐시는 꺼져도 우회하므로 제외합니다.';
    const risky = spec.nodes
      .filter((n) => n.type !== 'client' && n.type !== 'cache' && result.criticalPath.includes(n.id))
      .map((n) => ({ n, risk: metricOf(n.id)?.killed ? 1 : (n.tier === 'managed' ? 0.0001 : 0.005) ** n.replicas }));
    // 고장 확률은 자릿수 차이가 크므로 로그 길이로 비교한다.
    rows = risky.map(({ n, risk }) => ({ key: n.id, nodeId: n.id, label: n.label, value: metricOf(n.id)?.killed ? '꺼짐' : `${TIER_LABELS[n.tier]} ${n.replicas}대`, share: Math.max(0.04, 1 + Math.log10(risk) / 9) }));
  } else {
    title = `월 비용 ${formatUsd(result.cost.total)}`;
    lead = '실제 견적이 아니라 설계안끼리 비교하기 위한 근사치입니다.';
    formula = '서버 단가 × 대수, 사용자당 저장 용량, 전송량(GB)을 더합니다. CDN이 있으면 전송비가 줄어듭니다.';
    const nodes = result.nodes.filter((n) => n.monthlyUsd > 0).map((n) => ({ key: n.id, nodeId: n.id as string | undefined, label: label(n.id), usd: n.monthlyUsd }));
    const all = [...nodes, { key: '_egress', nodeId: undefined, label: '데이터 전송', usd: result.cost.egress }, { key: '_storage', nodeId: undefined, label: '저장 공간', usd: result.cost.storage }].sort((a, b) => b.usd - a.usd);
    const max = Math.max(...all.map((x) => x.usd), 1);
    rows = all.map((x) => ({ key: x.key, nodeId: x.nodeId, label: x.label, value: formatUsd(x.usd), share: x.usd / max }));
  }

  return (
    <Sheet open title={title} description={lead} onClose={onClose} testId="metric-sheet" width="max-w-lg">
      <ul className="space-y-1">
        {rows.map((r) => {
          const body = (
            <>
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-slate-100">{r.label}</span>
                <span className="shrink-0 font-bold tabular-nums text-slate-50">{r.value}</span>
              </span>
              <span className="mt-1.5 block h-1.5 rounded-full bg-page">
                <span className="block h-full rounded-full bg-sky-400" style={{ width: `${Math.min(100, r.share * 100)}%` }} />
              </span>
            </>
          );
          return (
            <li key={r.key}>
              {r.nodeId ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectNode(r.nodeId!);
                  }}
                  className="block w-full rounded-lg px-2 py-2.5 text-left hover:bg-raised"
                >
                  {body}
                </button>
              ) : (
                <div className="px-2 py-2.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 border-t border-slate-800 pt-3 text-xs text-slate-300">
        {formula}{' '}
        <a href={sourceUrl('docs/specs/simulator-math.md')} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-300 underline underline-offset-2">
          계산식 전체 보기
        </a>
      </p>
    </Sheet>
  );
}
