import { useEffect, useState } from 'react';
import {
  applyPatch,
  type ArchPatch,
  ArchPatchSchema,
  type ArchSpec,
  MQ_ENGINES,
  type MqEngine,
  type Tier,
  TIERS,
  type ValidationIssue,
} from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import {
  AlertOctagon,
  AlertTriangle,
  ExternalLink,
  Flame,
  Power,
  RotateCcw,
  Unplug,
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
import { NODE_STYLES } from '../lib/layout';
import { NodeTypeIcon } from './NodeTypeIcon';

interface InspectorPanelProps {
  spec: ArchSpec;
  simResult: SimResult;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onToggleKill: (nodeId: string) => void;
  onSpecChange: (nextSpec: ArchSpec) => void;
}

export function InspectorPanel({
  spec,
  simResult,
  selectedNodeId,
  onSelectNode,
  onToggleKill,
  onSpecChange,
}: InspectorPanelProps) {
  const selectedNode = selectedNodeId ? spec.nodes.find((n) => n.id === selectedNodeId) ?? null : null;
  const selectedMetrics = selectedNodeId ? simResult.nodes.find((m) => m.id === selectedNodeId) ?? null : null;

  const [replicaInput, setReplicaInput] = useState<string>('');
  const [patchIssues, setPatchIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    setReplicaInput(selectedNode ? String(selectedNode.replicas) : '');
    setPatchIssues([]);
  }, [selectedNode?.id, selectedNode?.replicas]);

  const applyNodeUpdate = (
    changes: { tier?: Tier; replicas?: number; mqEngine?: MqEngine },
    title: string,
  ) => {
    if (!selectedNode) return;
    const candidate = {
      title,
      rationale: '인스펙터 수동 편집',
      ops: [{ op: 'update_node' as const, nodeId: selectedNode.id, changes }],
    };
    const parsedPatch = ArchPatchSchema.safeParse(candidate);
    if (!parsedPatch.success) {
      setPatchIssues(
        parsedPatch.error.issues.map((i) => ({
          code: 'SCHEMA_ERROR' as const,
          message: `${i.path.join('.') || '(patch)'}: ${i.message}`,
          refs: [selectedNode.id],
        })),
      );
      return;
    }
    const patch: ArchPatch = parsedPatch.data;
    const res = applyPatch(spec, patch);
    if (!res.ok) {
      setPatchIssues(res.issues);
      return;
    }
    setPatchIssues([]);
    onSpecChange(res.spec);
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
      <div className="flex h-full flex-col gap-3 overflow-y-auto p-3.5" data-testid="inspector-empty">
        <div className="rounded-xl border border-slate-800 bg-[#111822] p-3.5">
          <h3 className="text-xs font-semibold text-slate-100">노드를 선택해 상세 지표와 구성을 편집하세요</h3>
          <p className="mt-1 text-xs text-slate-400">
            캔버스에서 노드를 클릭하거나 아래 목록에서 선택하면 티어·레플리카를 변경하고 장애(Kill)를 주입할 수 있습니다.
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            노드 목록 ({spec.nodes.length})
          </div>
          {spec.nodes.map((node) => {
            const m = simResult.nodes.find((x) => x.id === node.id);
            const visual = NODE_STYLES[node.type];
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => onSelectNode(node.id)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#111822] px-3 py-2 text-left transition-colors hover:border-sky-500/50 hover:bg-[#16202e]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${visual.iconBgClass}`}>
                    <NodeTypeIcon type={node.type} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-100">{node.label}</div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      {node.id} · {TIER_LABELS[node.tier]}×{node.replicas}
                    </div>
                  </div>
                </div>
                {m && (
                  <div className="shrink-0 text-right text-[11px] tabular-nums">
                    <div className={m.killed || m.down ? 'text-rose-300 font-semibold' : m.utilization >= 1 ? 'text-red-300 font-semibold' : 'text-slate-200'}>
                      {m.killed ? 'Kill' : m.down ? '연쇄 다운' : formatPercent(m.utilization, 0)}
                    </div>
                    {m.spof && <div className="text-[10px] text-amber-300">SPOF</div>}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const visual = NODE_STYLES[selectedNode.type];
  const isKilled = selectedMetrics.killed;
  const isCascadeDown = !isKilled && selectedMetrics.down;
  const isOverloaded = !isKilled && !isCascadeDown && selectedMetrics.utilization >= 1;
  const isCritical = simResult.syncAlive && simResult.criticalPath.includes(selectedNode.id);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3.5" data-testid="inspector-panel">
      {/* Node Header */}
      <div className="rounded-xl border border-slate-800 bg-[#111822] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${visual.iconBgClass}`}>
              <NodeTypeIcon type={selectedNode.type} className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-100">{selectedNode.label}</h3>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span className="font-mono">{selectedNode.id}</span>
                <span>·</span>
                <span>{NODE_TYPE_LABELS[selectedNode.type]}</span>
              </div>
            </div>
          </div>

          {selectedNode.type !== 'client' && (
            <button
              type="button"
              data-testid="inspector-kill-btn"
              onClick={() => onToggleKill(selectedNode.id)}
              aria-pressed={isKilled}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                isKilled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
              }`}
            >
              {isKilled ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>노드 복구</span>
                </>
              ) : (
                <>
                  <Power className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kill 주입</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Status Badges */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {isKilled && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
              <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
              중단됨 (Kill)
            </span>
          )}
          {isCascadeDown && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
              <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
              연쇄 다운
            </span>
          )}
          {isOverloaded && (
            <span className="inline-flex items-center gap-1 rounded-md border border-red-500/45 bg-red-500/20 px-2 py-0.5 text-[11px] font-semibold text-red-200">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              용량 과부하
            </span>
          )}
          {selectedMetrics.spof && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/45 bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              단일 장애점 (SPOF)
            </span>
          )}
          {isCritical && (
            <span className="inline-flex items-center rounded-md border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-300">
              크리티컬 패스 포함
            </span>
          )}
        </div>
      </div>

      {/* Node Simulation Metrics */}
      <section aria-label="노드 시뮬레이션 지표" className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-slate-800 bg-[#111822] p-2.5">
          <div className="text-[11px] text-slate-400">유입 / 유효 용량</div>
          <div className="mt-1 text-xs font-bold tabular-nums text-slate-100">
            {formatTps(selectedMetrics.inflowTps)} / {selectedNode.type === 'client' ? '∞' : formatTps(selectedMetrics.capacityTps)} TPS
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111822] p-2.5">
          <div className="text-[11px] text-slate-400">포화도</div>
          <div className={`mt-1 text-xs font-bold tabular-nums ${isOverloaded ? 'text-red-300' : 'text-slate-100'}`}>
            {formatPercent(selectedMetrics.utilization, 1)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111822] p-2.5">
          <div className="text-[11px] text-slate-400">노드 지연</div>
          <div className="mt-1 text-xs font-bold tabular-nums text-slate-100">
            {formatMs(selectedMetrics.latencyMs)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111822] p-2.5">
          <div className="text-[11px] text-slate-400">노드 월 비용</div>
          <div className="mt-1 text-xs font-bold tabular-nums text-slate-100">
            {formatUsd(selectedMetrics.monthlyUsd)}/월
          </div>
        </div>
      </section>

      {/* Configuration Editor (applies via shared applyPatch) */}
      <section aria-labelledby="node-edit-heading" className="space-y-3 rounded-xl border border-slate-800 bg-[#111822] p-3.5">
        <div className="flex items-center justify-between">
          <h4 id="node-edit-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            노드 구성 편집
          </h4>
          <span className="text-[10px] text-slate-500">applyPatch 검증</span>
        </div>

        {/* Tier Selector */}
        <div className="space-y-1.5">
          <label htmlFor="inspector-tier" className="block text-xs font-medium text-slate-300">
            티어 (Tier)
          </label>
          <select
            id="inspector-tier"
            data-testid="inspector-tier-select"
            value={selectedNode.tier}
            onChange={(e) => applyNodeUpdate({ tier: e.target.value as Tier }, `${selectedNode.id} 티어 변경`)}
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-[#0d131c] px-3 py-2 text-xs text-slate-100"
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
              레플리카 수 (1~20)
            </label>
            <span className="text-xs font-mono text-sky-300 tabular-nums">{selectedNode.replicas}개</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="레플리카 감소"
              onClick={() => handleReplicaSubmit(selectedNode.replicas - 1)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#0d131c] text-base font-bold text-slate-200 hover:border-sky-500/60"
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
              className="h-11 w-full rounded-xl border border-slate-700 bg-[#0d131c] px-3 text-center text-sm font-semibold tabular-nums text-slate-100"
            />
            <button
              type="button"
              aria-label="레플리카 증가"
              onClick={() => handleReplicaSubmit(selectedNode.replicas + 1)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#0d131c] text-base font-bold text-slate-200 hover:border-sky-500/60"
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

        {/* MQ Engine Selector + KRR Pulse Drilldown Link */}
        {selectedNode.type === 'mq' && (
          <div className="space-y-3 border-t border-slate-800 pt-3">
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
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-[#0d131c] px-3 py-2 text-xs text-slate-100"
              >
                {MQ_ENGINES.map((eng) => (
                  <option key={eng} value={eng}>
                    {MQ_ENGINE_LABELS[eng]}
                  </option>
                ))}
              </select>
            </div>

            <a
              href={selectedNode.meta.drilldownUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="krr-pulse-link"
              className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-orange-500/40 bg-orange-500/12 px-3.5 py-2.5 text-xs font-semibold text-orange-200 transition-colors hover:bg-orange-500/20"
            >
              <div>
                <div>KRR Pulse 실시간 큐 드릴다운</div>
                <div className="text-[10px] font-normal text-orange-300/80">
                  {MQ_ENGINE_LABELS[selectedNode.meta.engine]} 심층 분석 (새 탭)
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          </div>
        )}

        {/* Patch Validation Errors */}
        {patchIssues.length > 0 && (
          <div
            role="alert"
            data-testid="inspector-patch-error"
            className="rounded-lg border border-rose-500/45 bg-rose-950/40 p-2.5 text-xs text-rose-200"
          >
            <div className="font-semibold">패치 검증 실패 — 변경이 적용되지 않았습니다</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-rose-300">
              {patchIssues.map((issue, idx) => (
                <li key={`${issue.code}-${idx}`}>
                  [{issue.code}] {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
