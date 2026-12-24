import { type CSSProperties, useEffect, useState } from 'react';
import { type ArchSpec, MQ_ENGINES, type MqEngine, type PatchOp, type Tier, TIERS, type ValidationIssue } from '@shared/dsl';
import type { SimResult } from '@shared/simulator';
import { Power, Radio, Trash2, X } from 'lucide-react';
import { canLink, editSpec, makeEdge } from '../lib/edit';
import { nodeStatus } from '../lib/flow';
import { formatMs, formatPercent, formatTps, formatUsd, MQ_ENGINE_LABELS, TIER_LABELS } from '../lib/format';
import { NODE_TONE } from '../lib/lanes';
import { nodeKindLabel, nodeValueLabel } from './NodeCardView';
import { NodeTypeIcon } from './NodeTypeIcon';
import { Button, ButtonLink } from './ui';

const MAX_REPLICAS = 20;

/** 고른 부품이 없을 때: 안내와 전체 부품 목록 */
export function PartList({ spec, simResult, selectedNodeId, onSelectNode }: { spec: ArchSpec; simResult: SimResult; selectedNodeId: string | null; onSelectNode: (id: string) => void }) {
  return (
    <section aria-label="부품" data-testid="inspector-empty" className="border-b border-line bg-panel p-4">
      <h2 className="text-[15px] font-bold text-fg">부품</h2>
      <p className="text-xs text-mute">부품을 누르면 여기서 끄거나 크기와 대수를 바꾸고, 연결하거나 지울 수 있습니다.</p>
      <h3 className="sr-only">전체 부품 {spec.nodes.length}개</h3>
      <ul className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-1">
        {spec.nodes.map((node) => {
          const m = simResult.nodes.find((x) => x.id === node.id);
          const status = m && nodeStatus(m);
          const bad = status === 'hot' || status === 'down';
          return (
            <li key={node.id} className="min-w-0">
              <button type="button" data-testid={`part-${node.id}`} aria-current={node.id === selectedNodeId || undefined} onClick={() => onSelectNode(node.id)} className={`pick-row tone-${NODE_TONE[node.type]}`}>
                <span className="type-chip h-6 w-6">
                  <NodeTypeIcon type={node.type} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-fg">{node.label}</span>
                  <span className="hidden truncate text-2xs text-mute lg:block">
                    {TIER_LABELS[node.tier]} {node.replicas}대{m?.spof && <span className="text-warn-fg">, 단일 장애점</span>}
                  </span>
                </span>
                {m && <span className={`shrink-0 text-2xs font-semibold ${bad ? 'text-bad-fg' : status === 'warm' ? 'text-warn-fg' : 'text-mute'}`}>{nodeValueLabel(node, m)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface InspectorPanelProps {
  spec: ArchSpec;
  simResult: SimResult;
  nodeId: string;
  onToggleKill: (nodeId: string) => void;
  onSpecChange: (nextSpec: ArchSpec) => void;
}

/** 고른 부품의 상태와 설정 */
export function InspectorPanel({ spec, simResult, nodeId, onToggleKill, onSpecChange }: InspectorPanelProps) {
  const node = spec.nodes.find((n) => n.id === nodeId);
  const m = simResult.nodes.find((x) => x.id === nodeId);
  const [replicaInput, setReplicaInput] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    setReplicaInput(node ? String(node.replicas) : '');
    setIssues([]);
  }, [node?.id, node?.replicas]);

  if (!node || !m) return null;

  const applyOps = (title: string, ops: PatchOp[]) => {
    const res = editSpec(spec, title, ops);
    setIssues(res.ok ? [] : res.issues);
    if (res.ok) onSpecChange(res.spec);
  };
  const update = (title: string, changes: { tier?: Tier; replicas?: number; mqEngine?: MqEngine }) => applyOps(title, [{ op: 'update_node', nodeId: node.id, changes }]);
  const setReplicas = (n: number) => (n === node.replicas ? setIssues([]) : update(`${node.id} 대수를 ${n}대로 변경`, { replicas: n }));

  const status = nodeStatus(m);
  const client = node.type === 'client';
  const off = status === 'off';
  const critical = simResult.syncAlive && simResult.criticalPath.includes(node.id);
  const links = spec.edges.filter((e) => e.source === node.id || e.target === node.id);
  const targets = spec.nodes.filter((n) => n.id !== node.id && canLink(node.type, n.type) && !spec.edges.some((e) => e.source === node.id && e.target === n.id));

  return (
    <section aria-label={`${node.label} 설정`} data-testid="inspector-panel" className="border-b border-line bg-panel p-4">
      <div className={`flex items-center gap-3 tone-${NODE_TONE[node.type]}`}>
        <span className="type-chip h-9 w-9 rounded-lg">
          <NodeTypeIcon type={node.type} className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-bold text-fg">{node.label}</h2>
          <p className="truncate text-xs text-mute">
            {nodeKindLabel(node)}
            {!client && `, ${node.replicas}대`}
          </p>
        </div>
      </div>

      {(off || status === 'down' || status === 'hot' || m.spof || critical) && (
        <p className="mt-3 flex flex-wrap gap-1.5">
          {off && <span className="badge" data-tone="bad">중단됨 (Kill)</span>}
          {status === 'down' && <span className="badge" data-tone="bad">함께 멈춤</span>}
          {status === 'hot' && <span className="badge" data-tone="bad">용량 과부하</span>}
          {m.spof && <span className="badge" data-tone="warn">단일 장애점</span>}
          {critical && <span className="badge">가장 오래 걸리는 경로</span>}
        </p>
      )}

      <dl className="my-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs [&_dd]:text-right [&_dd]:font-semibold [&_dt]:text-mute">
        <dt>들어오는 요청</dt>
        <dd>{formatTps(m.inflowTps)} TPS</dd>
        {client ? (
          <>
            <dt className="col-span-2">트래픽이 시작되는 곳입니다. 사용자 수는 트래픽에서 바꿉니다.</dt>
          </>
        ) : (
          <>
            <dt>사용률</dt>
            <dd className={status === 'hot' ? 'text-bad-fg' : status === 'warm' ? 'text-warn-fg' : ''}>{off ? '0%' : formatPercent(m.utilization, 1)}</dd>
            <dt>응답 시간</dt>
            <dd>{formatMs(m.latencyMs)}</dd>
            <dt>월 비용</dt>
            <dd>{formatUsd(m.monthlyUsd)}</dd>
          </>
        )}
      </dl>

      {!client && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-2xs text-mute">
              서버 크기
              <select data-testid="inspector-tier-select" value={node.tier} onChange={(e) => update(`${node.id} 크기 변경`, { tier: e.target.value as Tier })} className="field mt-1">
                {TIERS.map((t) => (
                  <option key={t} value={t}>
                    {TIER_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <div className="text-2xs text-mute">
              <label htmlFor="inspector-replicas">대수 (1~{MAX_REPLICAS})</label>
              <div className="stepper mt-1 text-fg">
                <button type="button" aria-label="레플리카 감소" disabled={node.replicas <= 1} onClick={() => setReplicas(node.replicas - 1)}>
                  −
                </button>
                <input
                  id="inspector-replicas"
                  data-testid="inspector-replicas-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_REPLICAS}
                  value={replicaInput}
                  onChange={(e) => {
                    setReplicaInput(e.target.value);
                    if (e.target.value.trim() !== '' && !Number.isNaN(Number(e.target.value))) setReplicas(Number(e.target.value));
                  }}
                />
                <button type="button" aria-label="레플리카 증가" disabled={node.replicas >= MAX_REPLICAS} onClick={() => setReplicas(node.replicas + 1)}>
                  +
                </button>
              </div>
            </div>
          </div>
          <input
            aria-label="레플리카 슬라이더"
            type="range"
            min={1}
            max={MAX_REPLICAS}
            step={1}
            value={node.replicas}
            aria-valuetext={`${node.replicas}대`}
            style={{ '--p': `${((node.replicas - 1) / (MAX_REPLICAS - 1)) * 100}%` } as CSSProperties}
            onChange={(e) => setReplicas(Number(e.target.value))}
            className="studio-slider touch-slider mb-1 w-full"
          />
          {node.type === 'mq' && (
            <label className="mb-2 block text-2xs text-mute">
              큐 엔진
              <select data-testid="inspector-mq-engine-select" value={node.meta.engine} onChange={(e) => update(`${node.id} 큐 엔진 변경`, { mqEngine: e.target.value as MqEngine })} className="field mt-1">
                {MQ_ENGINES.map((eng) => (
                  <option key={eng} value={eng}>
                    {MQ_ENGINE_LABELS[eng]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {issues.length > 0 && <PatchErrors issues={issues} />}
          <Button variant={off ? 'revive' : 'danger'} icon={Power} aria-pressed={off} data-testid="inspector-kill-btn" onClick={() => onToggleKill(node.id)} className="w-full">
            {off ? '다시 켜기' : '이 부품 끄기'}
          </Button>
        </>
      )}
      {client && issues.length > 0 && <PatchErrors issues={issues} />}

      {node.type === 'mq' && (
        <ButtonLink variant="krr" external icon={Radio} href={node.meta.drilldownUrl} data-testid="krr-pulse-link" className="mt-2 min-h-[52px] w-full">
          <span className="text-left leading-tight">
            KRR Pulse에서 큐 비교하기
            <span className="mt-0.5 block text-[11px] font-medium text-mute">KRR Pulse 심화 브로커 시뮬레이터, 새 탭</span>
          </span>
        </ButtonLink>
      )}

      {/* 끌어서 잇기 어려운 터치 화면과 키보드에서도 편집할 수 있게 한다 */}
      <div data-testid="inspector-connections" className="mt-4">
        <h3 className="text-xs font-semibold text-mute">연결</h3>
        <ul className="mt-1">
          {links.map((e) => {
            const outgoing = e.source === node.id;
            const other = spec.nodes.find((n) => n.id === (outgoing ? e.target : e.source));
            return (
              <li key={e.id} className="flex items-center justify-between gap-2 border-b border-line text-xs">
                <span className="min-w-0 truncate">
                  <span className="text-mute">{outgoing ? '보냄' : '받음'}</span> {other?.label}
                  {e.mode === 'async' && <span className="ml-1.5 text-lane-async">비동기</span>}
                </span>
                <button type="button" aria-label={`${other?.label} 연결 끊기`} onClick={() => applyOps('연결 끊기', [{ op: 'remove_edge', edgeId: e.id }])} className="grid h-10 w-10 shrink-0 place-items-center rounded-btn text-mute hover:bg-btn-hover hover:text-bad-fg">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        {targets.length > 0 && (
          <select
            aria-label="새 연결 대상"
            data-testid="inspector-add-edge"
            value=""
            onChange={(e) => {
              const target = targets.find((n) => n.id === e.target.value);
              if (target) applyOps('연결 추가', [{ op: 'add_edge', edge: makeEdge(spec, node, target) }]);
            }}
            className="field mt-2"
          >
            <option value="">다른 부품으로 잇기</option>
            {targets.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {!client && (
        <Button icon={Trash2} data-testid="inspector-delete" onClick={() => applyOps(`${node.label} 삭제`, [{ op: 'remove_node', nodeId: node.id }])} className="mt-3 w-full">
          설계도에서 삭제
        </Button>
      )}
    </section>
  );
}

function PatchErrors({ issues }: { issues: ValidationIssue[] }) {
  return (
    <div role="alert" data-testid="inspector-patch-error" className="my-2 rounded-btn border border-bad/60 bg-bad/10 p-2.5 text-xs text-bad-fg">
      <p className="font-semibold">패치 검증 실패. 설계도는 바뀌지 않았습니다</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-2xs text-fg">
        {issues.map((issue, i) => (
          <li key={`${issue.code}-${i}`}>
            [{issue.code}] {issue.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
