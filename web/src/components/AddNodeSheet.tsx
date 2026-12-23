import { useMemo, useState } from 'react';
import { type ArchSpec, NODE_TYPES, type NodeType, type PatchOp } from '@shared/dsl';
import { canLink, editSpec, makeEdge, makeNode } from '../lib/edit';
import { NODE_TYPE_LABELS } from '../lib/format';
import { NodeTypeIcon } from './NodeTypeIcon';
import { Sheet } from './ui';

const TYPE_HINTS: Record<Exclude<NodeType, 'client'>, string> = {
  cdn: '이미지를 가까운 곳에서',
  lb: '요청을 여러 대로 나눔',
  api: '요청을 처리',
  cache: 'DB 대신 빠르게 답함',
  mq: '나중에 할 일을 줄 세움',
  worker: '쌓인 일을 처리',
  db: '데이터를 저장',
  storage: '큰 파일을 보관',
};
const TYPES = NODE_TYPES.filter((t): t is Exclude<NodeType, 'client'> => t !== 'client');

interface AddNodeSheetProps {
  open: boolean;
  spec: ArchSpec;
  onClose: () => void;
  onAdded: (spec: ArchSpec, nodeId: string) => void;
}

const selectClass = 'mt-1 min-h-[46px] w-full rounded-lg border border-slate-600 bg-page px-3 text-sm text-slate-100';

export function AddNodeSheet({ open, spec, onClose, onAdded }: AddNodeSheetProps) {
  const [type, setType] = useState<Exclude<NodeType, 'client'>>('cache');
  const [name, setName] = useState('');
  const [fromChoice, setFrom] = useState('');
  const [toChoice, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fromOptions = useMemo(() => spec.nodes.filter((n) => canLink(n.type, type)), [spec, type]);
  const toOptions = useMemo(() => spec.nodes.filter((n) => canLink(type, n.type)), [spec, type]);
  const from = fromOptions.find((n) => n.id === fromChoice) ?? fromOptions[0];
  const to = toOptions.find((n) => n.id === toChoice);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!from) return;
    const node = makeNode(spec, type, name.trim() || NODE_TYPE_LABELS[type]);
    const ops: PatchOp[] = [
      { op: 'add_node', node },
      { op: 'add_edge', edge: makeEdge(spec, from, node) },
    ];
    if (to) ops.push({ op: 'add_edge', edge: makeEdge(spec, node, to) });
    const res = editSpec(spec, `${node.label} 추가`, ops);
    if (!res.ok) {
      setError(res.issues[0]?.message ?? '추가할 수 없습니다.');
      return;
    }
    setError(null);
    setName('');
    setTo('');
    onAdded(res.spec, node.id);
  };

  return (
    <Sheet open={open} title="부품 추가" description="종류를 고르고 어디에 이을지 정하세요. 이을 수 없는 곳은 목록에 나오지 않습니다." onClose={onClose} testId="add-node-sheet">
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="sr-only">부품 종류</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                data-testid={`add-type-${t}`}
                aria-pressed={t === type}
                onClick={() => {
                  setType(t);
                  setError(null);
                }}
                className={`flex min-h-[84px] flex-col justify-between rounded-lg border p-2.5 text-left ${t === type ? 'border-chalk bg-paper text-ink' : 'border-slate-700 text-slate-100 hover:bg-raised'}`}
              >
                <NodeTypeIcon type={t} className="h-5 w-5" />
                <span>
                  <span className="block text-sm font-bold">{NODE_TYPE_LABELS[t]}</span>
                  <span className={`block text-2xs leading-snug ${t === type ? 'text-ink/75' : 'text-slate-400'}`}>{TYPE_HINTS[t]}</span>
                </span>
              </button>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs text-slate-300">
          이름
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={NODE_TYPE_LABELS[type]} className={selectClass} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-300">
            요청을 보내는 쪽
            <select value={from?.id ?? ''} onChange={(e) => setFrom(e.target.value)} className={selectClass} data-testid="add-from">
              {fromOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-300">
            다음으로 보낼 곳 (선택)
            <select value={to?.id ?? ''} onChange={(e) => setTo(e.target.value)} disabled={toOptions.length === 0} className={`${selectClass} disabled:opacity-50`}>
              <option value="">없음</option>
              {toOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!from && <p className="text-xs text-chalk">{NODE_TYPE_LABELS[type]}에 요청을 보낼 수 있는 부품이 아직 없습니다. {type === 'worker' ? '메시지 큐를' : 'API 서버를'} 먼저 추가하세요.</p>}
        {error && (
          <p role="alert" className="text-xs text-pencil">
            {error}
          </p>
        )}
        <button type="submit" disabled={!from} data-testid="add-node-submit" className="min-h-[48px] w-full rounded-lg bg-chalk text-sm font-bold text-ink hover:bg-chalk-soft disabled:opacity-50">
          설계도에 추가
        </button>
      </form>
    </Sheet>
  );
}
