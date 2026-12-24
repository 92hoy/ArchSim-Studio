import { useMemo, useState } from 'react';
import { type ArchSpec, NODE_TYPES, type NodeType, type PatchOp } from '@shared/dsl';
import { canLink, editSpec, makeEdge, makeNode } from '../lib/edit';
import { NODE_TYPE_LABELS } from '../lib/format';
import { NODE_TONE } from '../lib/lanes';
import { NodeTypeIcon } from './NodeTypeIcon';
import { Button } from './ui';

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

interface AddNodeFormProps {
  spec: ArchSpec;
  onAdded: (spec: ArchSpec, nodeId: string) => void;
}

/** 펼침 메뉴 `부품 추가`의 내용. 종류, 이름, 이을 곳을 정한다. */
export function AddNodeForm({ spec, onAdded }: AddNodeFormProps) {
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
    <form onSubmit={submit} className="space-y-3 pb-1 lg:px-4 lg:pb-4">
      <p className="text-xs text-mute">역할에 맞는 칸에 놓입니다. 이을 수 없는 곳은 목록에 나오지 않습니다.</p>
      <fieldset>
        <legend className="sr-only">부품 종류</legend>
        <div className="grid grid-cols-2 gap-1.5">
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
              className={`type-pick tone-${NODE_TONE[t]}`}
            >
              <span className="type-chip h-[26px] w-[26px]">
                <NodeTypeIcon type={t} className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-fg">{NODE_TYPE_LABELS[t]}</span>
                <span className="block text-[11px] leading-tight text-mute">{TYPE_HINTS[t]}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block text-xs text-mute">
        이름
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={NODE_TYPE_LABELS[type]} className="field mt-1" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0 text-xs text-mute">
          요청을 보내는 쪽
          <select value={from?.id ?? ''} onChange={(e) => setFrom(e.target.value)} disabled={!from} className="field mt-1 disabled:opacity-50" data-testid="add-from">
            {fromOptions.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-0 text-xs text-mute">
          다음으로 보낼 곳
          <select value={to?.id ?? ''} onChange={(e) => setTo(e.target.value)} disabled={toOptions.length === 0} className="field mt-1 disabled:opacity-50" data-testid="add-to">
            <option value="">없음</option>
            {toOptions.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!from && <p className="text-xs text-warn-fg">{NODE_TYPE_LABELS[type]}에 요청을 보낼 수 있는 부품이 아직 없습니다. {type === 'worker' ? '메시지 큐를' : 'API 서버를'} 먼저 추가하세요.</p>}
      {error && (
        <p role="alert" className="text-xs text-bad-fg">
          {error}
        </p>
      )}
      <Button type="submit" disabled={!from} data-testid="add-node-submit" className="add-submit w-full">
        설계도에 추가
      </Button>
    </form>
  );
}
