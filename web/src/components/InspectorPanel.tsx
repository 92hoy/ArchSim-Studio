import { useEffect, useState } from 'react';
import {
  type ArchSpec,
  type PatchOp,
  MQ_ENGINES,
  type MqEngine,
  type Tier,
  TIERS,
  type ValidationIssue,
  type Workload,
} from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  Clock,
  DollarSign,
  ExternalLink,
  Flame,
  Gauge,
  Power,
  RotateCcw,
  Trash2,
  SlidersHorizontal,
  Unplug,
  X,
} from 'lucide-react';
import {
  formatMs,
  formatPercent,
  formatTps,
  formatUsd,
  MQ_ENGINE_LABELS,
  NODE_TYPE_LABELS,
  TIER_LABELS,
} from '../lib/format';
import { canLink, editSpec, makeEdge } from '../lib/edit';
import { NODE_STYLES } from '../lib/layout';
import { NodeTypeIcon } from './NodeTypeIcon';

interface InspectorPanelProps {
  spec: ArchSpec;
  workload: Workload;
  simResult: SimResult;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onToggleKill: (nodeId: string) => void;
  onSpecChange: (nextSpec: ArchSpec) => void;
  onChangeWorkload: (next: Workload) => void;
}

export function InspectorPanel({
  spec,
  workload,
  simResult,
  selectedNodeId,
  onSelectNode,
  onToggleKill,
  onSpecChange,
  onChangeWorkload,
}: InspectorPanelProps) {
  const selectedNode = selectedNodeId ? spec.nodes.find((n) => n.id === selectedNodeId) ?? null : null;
  const selectedMetrics = selectedNodeId ? simResult.nodes.find((m) => m.id === selectedNodeId) ?? null : null;

  const [replicaInput, setReplicaInput] = useState<string>('');
  const [patchIssues, setPatchIssues] = useState<ValidationIssue[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    setReplicaInput(selectedNode ? String(selectedNode.replicas) : '');
    setPatchIssues([]);
  }, [selectedNode?.id, selectedNode?.replicas]);

  const applyOps = (title: string, ops: PatchOp[]): boolean => {
    const res = editSpec(spec, title, ops);
    setPatchIssues(res.ok ? [] : res.issues);
    if (res.ok) onSpecChange(res.spec);
    return res.ok;
  };

  const applyNodeUpdate = (
    changes: { tier?: Tier; replicas?: number; mqEngine?: MqEngine },
    title: string,
  ) => {
    if (!selectedNode) return;
    applyOps(title, [{ op: 'update_node', nodeId: selectedNode.id, changes }]);
  };

  const handleReplicaSubmit = (rawValue: number) => {
    if (!selectedNode) return;
    if (rawValue === selectedNode.replicas) {
      setPatchIssues([]);
      return;
    }
    applyNodeUpdate({ replicas: rawValue }, `${selectedNode.id} 레플리카 ${rawValue}로 변경`);
  };

  if (!selectedNode || !selectedMetrics) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3.5" data-testid="inspector-empty">
        <div className="rounded-xl border border-slate-800 bg-raised p-3.5">
          <h3 className="text-xs font-semibold text-slate-100">부품을 고르면 끄거나 바꿀 수 있습니다</h3>
          <p className="mt-1 text-xs text-slate-400">
            설계도에서 누르거나 아래 목록에서 고르세요.
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="text-2xs font-semibold text-slate-400">
            전체 부품 {spec.nodes.length}개
          </div>
          {spec.nodes.map((node) => {
            const m = simResult.nodes.find((x) => x.id === node.id);
            const visual = NODE_STYLES[node.type];
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => onSelectNode(node.id)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-raised px-3 py-2 text-left transition-colors hover:border-sky-500/50 hover:bg-raised"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${visual.iconBgClass}`}>
                    <NodeTypeIcon type={node.type} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-100">{node.label}</div>
                    <div className="truncate font-mono text-2xs text-slate-400">
                      {TIER_LABELS[node.tier]} {node.replicas}대
                    </div>
                  </div>
                </div>
                {m && (
                  <div className="shrink-0 text-right text-2xs tabular-nums">
                    <div
                      className={
                        m.killed || m.down
                          ? 'font-semibold text-rose-300'
                          : m.utilization >= 1
                            ? 'font-semibold text-red-300'
                            : 'text-slate-200'
                      }
                    >
                      {m.killed ? 'Kill' : m.down ? '함께 멈춤' : formatPercent(m.utilization, 0)}
                    </div>
                    {m.spof && <div className="text-2xs text-amber-300">SPOF</div>}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const linkTargets = spec.nodes.filter(
    (n) => n.id !== selectedNode.id && canLink(selectedNode.type, n.type) && !spec.edges.some((e) => e.source === selectedNode.id && e.target === n.id),
  );
  const visual = NODE_STYLES[selectedNode.type];
  const isKilled = selectedMetrics.killed;
  const isCascadeDown = !isKilled && selectedMetrics.down;
  const isOverloaded = !isKilled && !isCascadeDown && selectedMetrics.utilization >= 1;
  const isWarn = !isKilled && !isCascadeDown && selectedMetrics.utilization >= 0.7 && selectedMetrics.utilization < 1;
  const isCritical = simResult.syncAlive && simResult.criticalPath.includes(selectedNode.id);
  const utilPct = Math.min(100, Math.max(0, selectedMetrics.utilization * 100));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 overflow-y-auto p-3.5" data-testid="inspector-panel">
      {/* Node Identity Header */}
      <div className="rounded-xl border border-slate-800 bg-raised p-3">
        <div className="flex items-center gap-2.5">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${visual.iconBgClass}`}>
            <NodeTypeIcon type={selectedNode.type} className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-bold text-slate-100">{selectedNode.label}</h3>
            <div className="flex items-center gap-1.5 text-2xs text-slate-400">
              <span className="truncate">
                {NODE_TYPE_LABELS[selectedNode.type]}, {TIER_LABELS[selectedNode.tier]} {selectedNode.replicas}대
              </span>
            </div>
          </div>
        </div>

        {/* Status Badges */}
        {(isKilled || isCascadeDown || isOverloaded || selectedMetrics.spof || isCritical) && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {isKilled && (
              <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 text-2xs font-semibold text-rose-200">
                <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                중단됨 (Kill)
              </span>
            )}
            {isCascadeDown && (
              <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-2xs font-semibold text-rose-300">
                <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                함께 멈춤
              </span>
            )}
            {isOverloaded && (
              <span className="inline-flex items-center gap-1 rounded-md border border-red-500/45 bg-red-500/20 px-2 py-0.5 text-2xs font-semibold text-red-200">
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                용량 과부하
              </span>
            )}
            {selectedMetrics.spof && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/45 bg-amber-500/20 px-2 py-0.5 text-2xs font-semibold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                단일 장애점 (SPOF)
              </span>
            )}
            {isCritical && (
              <span className="inline-flex items-center rounded-md border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 text-2xs font-medium text-sky-300">
                가장 오래 걸리는 경로
              </span>
            )}
          </div>
        )}
      </div>

      {/* Prominent Large Kill Toggle */}
      {selectedNode.type !== 'client' ? (
        <button
          type="button"
          data-testid="inspector-kill-btn"
          onClick={() => onToggleKill(selectedNode.id)}
          aria-pressed={isKilled}
          className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
            isKilled
              ? 'border-emerald-500/60 bg-emerald-500/16 text-emerald-100 hover:bg-emerald-500/24'
              : 'border-rose-500/55 bg-rose-500/15 text-rose-100 hover:bg-rose-500/24'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isKilled ? (
              <RotateCcw className="h-5 w-5 shrink-0 text-emerald-300" aria-hidden="true" />
            ) : (
              <Power className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
            )}
            <div>
              <div className="text-sm font-bold leading-tight">
                {isKilled ? '다시 켜기' : '꺼보기 (Kill)'}
              </div>
              <div className="mt-0.5 text-2xs opacity-85">
                {isKilled ? '이 부품을 되살립니다' : '이 부품이 죽으면 어디까지 번지는지 봅니다'}
              </div>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-2xs font-bold ${
              isKilled ? 'bg-emerald-500/25 text-emerald-200' : 'bg-rose-500/25 text-rose-200'
            }`}
          >
            {isKilled ? '꺼짐' : '켜짐'}
          </span>
        </button>
      ) : (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-200">
          <div className="font-semibold">트래픽이 시작되는 곳</div>
          <p className="mt-0.5 text-2xs text-sky-300/80">
            유입 트래픽 {formatTps(selectedMetrics.inflowTps)} req/s가 여기서 출발합니다.
          </p>
        </div>
      )}

      {/* Core 3 Metrics: 포화도 · 지연 · 비용 */}
      <section aria-label="노드 핵심 지표" className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-slate-800 bg-raised p-2.5">
          <div className="flex items-center gap-1 text-2xs text-slate-400">
            <Gauge className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>포화도</span>
          </div>
          <div
            className={`mt-1 text-sm font-bold tabular-nums ${
              isOverloaded ? 'text-red-300' : isWarn ? 'text-amber-300' : 'text-slate-100'
            }`}
          >
            {isKilled ? '0%' : formatPercent(selectedMetrics.utilization, 1)}
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full ${
                isKilled ? 'bg-slate-600' : isOverloaded ? 'bg-red-500' : isWarn ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${utilPct}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-raised p-2.5">
          <div className="flex items-center gap-1 text-2xs text-slate-400">
            <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>지연</span>
          </div>
          <div className="mt-1 text-sm font-bold tabular-nums text-slate-100">
            {formatMs(selectedMetrics.latencyMs)}
          </div>
          <div className="mt-1 truncate text-2xs text-slate-400 tabular-nums">
            {formatTps(selectedMetrics.inflowTps)} TPS
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-raised p-2.5">
          <div className="flex items-center gap-1 text-2xs text-slate-400">
            <DollarSign className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            <span>비용</span>
          </div>
          <div className="mt-1 text-sm font-bold tabular-nums text-slate-100">
            {formatUsd(selectedMetrics.monthlyUsd)}
          </div>
          <div className="mt-1 text-2xs text-slate-400">월 예상</div>
        </div>
      </section>

      {/* KRR Pulse Deep Broker Simulator Card — ALWAYS OUTSIDE ACCORDION for MQ nodes */}
      {selectedNode.type === 'mq' && (
        <a
          href={selectedNode.meta.drilldownUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="krr-pulse-link"
          className="group flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border border-orange-400/55 bg-orange-500/14 px-3.5 py-3 text-left transition-colors hover:border-orange-300 hover:bg-orange-500/22"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Activity className="h-4 w-4 shrink-0 text-orange-300" aria-hidden="true" />
              <span className="truncate text-xs font-bold text-orange-100">
                KRR Pulse 심화 브로커 시뮬레이터
              </span>
            </div>
            <p className="mt-0.5 text-2xs text-orange-200/85">
              {MQ_ENGINE_LABELS[selectedNode.meta.engine]} 파티션·컨슈머 랙·브로커 처리량을 심층 분석합니다 (새 탭)
            </p>
          </div>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-orange-400/40 bg-orange-500/20 text-orange-200 transition-colors group-hover:bg-orange-500/30">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </span>
        </a>
      )}

      {selectedNode.type !== 'client' && (
      <>
      <section aria-label="크기와 대수" className="space-y-3.5 rounded-xl border border-slate-800 bg-raised p-3.5">
            {/* Tier Selector */}
            <div className="space-y-1.5">
              <label htmlFor="inspector-tier" className="block text-xs font-medium text-slate-300">
                서버 크기
              </label>
              <select
                id="inspector-tier"
                data-testid="inspector-tier-select"
                value={selectedNode.tier}
                onChange={(e) => applyNodeUpdate({ tier: e.target.value as Tier }, `${selectedNode.id} 티어 변경`)}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-page px-3 py-2 text-xs text-slate-100"
              >
                {TIERS.map((t) => (
                  <option key={t} value={t}>
                    {TIER_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            {/* Replicas Control (1..20) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="inspector-replicas" className="text-xs font-medium text-slate-300">
                  대수 (1~20)
                </label>
                <span className="font-mono text-xs text-sky-300 tabular-nums">{selectedNode.replicas}개</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="레플리카 감소"
                  onClick={() => handleReplicaSubmit(selectedNode.replicas - 1)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-page text-base font-bold text-slate-200 hover:border-sky-500/60"
                >
                  −
                </button>
                <input
                  id="inspector-replicas"
                  data-testid="inspector-replicas-input"
                  type="number"
                  min={1}
                  max={20}
                  value={replicaInput}
                  onChange={(e) => {
                    setReplicaInput(e.target.value);
                    const parsed = Number(e.target.value);
                    if (e.target.value.trim() !== '' && !Number.isNaN(parsed)) {
                      handleReplicaSubmit(parsed);
                    }
                  }}
                  className="h-11 w-full rounded-xl border border-slate-700 bg-page px-3 text-center text-sm font-semibold tabular-nums text-slate-100"
                />
                <button
                  type="button"
                  aria-label="레플리카 증가"
                  onClick={() => handleReplicaSubmit(selectedNode.replicas + 1)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-page text-base font-bold text-slate-200 hover:border-sky-500/60"
                >
                  +
                </button>
              </div>
              <input
                aria-label="레플리카 슬라이더"
                type="range"
                min={1}
                max={20}
                step={1}
                value={selectedNode.replicas}
                onChange={(e) => handleReplicaSubmit(Number(e.target.value))}
                className="studio-slider w-full"
              />
            </div>

            {/* MQ Engine Selector */}
            {selectedNode.type === 'mq' && (
              <div className="space-y-1.5">
                <label htmlFor="inspector-mq-engine" className="block text-xs font-medium text-slate-300">
                  MQ 엔진
                </label>
                <select
                  id="inspector-mq-engine"
                  data-testid="inspector-mq-engine-select"
                  value={selectedNode.meta.engine}
                  onChange={(e) =>
                    applyNodeUpdate({ mqEngine: e.target.value as MqEngine }, `${selectedNode.id} MQ 엔진 변경`)
                  }
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-page px-3 py-2 text-xs text-slate-100"
                >
                  {MQ_ENGINES.map((eng) => (
                    <option key={eng} value={eng}>
                      {MQ_ENGINE_LABELS[eng]}
                    </option>
                  ))}
                </select>
              </div>
            )}
      </section>

            {/* Patch Validation Errors */}
      {patchIssues.length > 0 && (
              <div
                role="alert"
                data-testid="inspector-patch-error"
                className="rounded-lg border border-rose-500/45 bg-rose-950/40 p-2.5 text-xs text-rose-200"
              >
                <div className="font-semibold">패치 검증 실패. 설계도는 바뀌지 않았습니다</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-2xs text-rose-300">
            {patchIssues.map((issue, idx) => (
                    <li key={`${issue.code}-${idx}`}>
                      [{issue.code}] {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

      </>
      )}

      {/* 연결: 끌어서 잇기 어려운 터치 화면에서도 편집할 수 있게 한다 */}
      <section aria-label="연결" data-testid="inspector-connections" className="rounded-xl border border-slate-800 bg-raised p-3.5">
        <h4 className="text-xs font-semibold text-slate-200">연결</h4>
        <ul className="mt-2 space-y-1">
          {spec.edges
            .filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
            .map((e) => {
              const outgoing = e.source === selectedNode.id;
              const other = spec.nodes.find((n) => n.id === (outgoing ? e.target : e.source));
              return (
                <li key={e.id} className="flex items-center justify-between gap-2 rounded-lg bg-panel pl-3 text-xs">
                  <span className="min-w-0 truncate text-slate-100">
                    <span className="text-slate-400">{outgoing ? '보냄' : '받음'}</span> {other?.label}
                    {e.mode === 'async' && <span className="ml-1.5 text-orange-200">비동기</span>}
                  </span>
                  <button type="button" aria-label={`${other?.label} 연결 끊기`} onClick={() => applyOps('연결 끊기', [{ op: 'remove_edge', edgeId: e.id }])} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:text-pencil">
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
        </ul>
        {linkTargets.length > 0 && (
          <select
            aria-label="새 연결 대상"
            data-testid="inspector-add-edge"
            value=""
            onChange={(e) => {
              const target = linkTargets.find((n) => n.id === e.target.value);
              if (target) applyOps('연결 추가', [{ op: 'add_edge', edge: makeEdge(spec, selectedNode, target) }]);
            }}
            className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-600 bg-page px-3 text-xs text-slate-100"
          >
            <option value="">다른 부품으로 잇기</option>
            {linkTargets.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        )}
      </section>

      {/* Collapsible Advanced Settings Accordion (default closed) */}
      <section className="rounded-xl border border-slate-800 bg-raised overflow-hidden">
        <button
          type="button"
          data-testid="inspector-advanced-toggle"
          aria-expanded={advancedOpen}
          aria-controls="inspector-advanced-content"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800/50"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span>트래픽 성격 (피크 배수, 캐시 히트율)</span>
          </span>
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {advancedOpen && (
          <div
            id="inspector-advanced-content"
            data-testid="inspector-advanced-content"
            className="space-y-3.5 border-t border-slate-800 p-3.5"
          >
            {/* Workload Advanced Sliders: Peak Factor & Cache Hit Rate */}
            <div className="space-y-3">

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="slider-peak" className="text-xs font-medium text-slate-300">
                    피크 배수
                  </label>
                  <span className="text-xs font-bold tabular-nums text-slate-100">{workload.peakFactor.toFixed(1)}×</span>
                </div>
                <input
                  id="slider-peak"
                  data-testid="slider-peak"
                  type="range"
                  min={1}
                  max={20}
                  step={0.5}
                  value={workload.peakFactor}
                  onChange={(e) => onChangeWorkload({ ...workload, peakFactor: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="slider-cache-hit" className="text-xs font-medium text-slate-300">
                    캐시 히트율
                  </label>
                  <span className="text-xs font-bold tabular-nums text-amber-300">
                    {Math.round(workload.cacheHitRate * 100)}%
                  </span>
                </div>
                <input
                  id="slider-cache-hit"
                  data-testid="slider-cache-hit"
                  type="range"
                  min={0}
                  max={0.99}
                  step={0.01}
                  value={workload.cacheHitRate}
                  onChange={(e) => onChangeWorkload({ ...workload, cacheHitRate: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>
            </div>

          </div>
        )}
      </section>

      {selectedNode.type !== 'client' && (
        <button
          type="button"
          data-testid="inspector-delete"
          onClick={() => applyOps(`${selectedNode.label} 삭제`, [{ op: 'remove_node', nodeId: selectedNode.id }])}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-raised hover:text-pencil"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          설계도에서 삭제
        </button>
      )}
    </div>
  );
}
