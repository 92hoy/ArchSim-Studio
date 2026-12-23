import { useState } from 'react';
import { Search } from 'lucide-react';
import { PATTERNS } from '../../../scripts/patterns';
import { Sheet } from './ui';

export function PatternSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const list = PATTERNS.filter((p) => !needle || `${p.title} ${p.snippet}`.toLowerCase().includes(needle));
  return (
    <Sheet open={open} title={`설계 패턴 ${PATTERNS.length}개`} description="AI는 이 목록에서 근거를 찾은 경우에만 고칠 방법을 제안합니다." onClose={onClose} testId="pattern-sheet" width="max-w-2xl">
      <label className="relative block">
        <span className="sr-only">패턴 검색</span>
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 캐시, 이중화, 큐" className="min-h-[46px] w-full rounded-lg border border-slate-600 bg-page pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500" />
      </label>
      <ul className="mt-3 divide-y divide-slate-800">
        {list.map((p) => (
          <li key={p.id} className="py-3">
            <h3 className="text-sm font-bold text-slate-50">{p.title}</h3>
            <p className="mt-1 max-w-[70ch] text-xs text-slate-300">{p.snippet}</p>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="py-8 text-center text-sm text-slate-300">"{q}"에 맞는 패턴이 없습니다. 다른 낱말로 찾아보세요.</p>}
    </Sheet>
  );
}
