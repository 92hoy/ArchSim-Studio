import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { AppAction } from '../lib/actions';
import { ActionRow, Sheet } from './ui';

export function CommandSheet({ open, actions, onClose }: { open: boolean; actions: AppAction[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setAt(0);
    inputRef.current?.focus();
  }, [open]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = actions.filter((a) => !a.disabled && words.every((w) => `${a.label} ${a.hint ?? ''}`.toLowerCase().includes(w)));

  return (
    <Sheet open={open} title="빠른 검색" onClose={onClose} testId="command-sheet" width="max-w-lg">
      <label className="relative block">
        <span className="sr-only">기능이나 부품 검색</span>
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-mute" aria-hidden="true" />
        <input
          ref={inputRef}
          value={q}
          data-testid="command-input"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={list.length > 0}
          aria-controls="command-list"
          aria-activedescendant={list[at] && `command-${list[at].id}`}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % Math.max(1, list.length);
              setAt(next);
              listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              (listRef.current?.children[at]?.firstElementChild as HTMLElement | null)?.click();
            }
          }}
          placeholder="기능, 질문, 부품 이름"
          className="min-h-[46px] w-full rounded-btn border border-line-strong bg-bg pl-9 pr-3 text-base sm:text-sm text-fg placeholder:text-mute"
        />
      </label>
      <div ref={listRef} id="command-list" role="listbox" aria-label="검색 결과" className="mt-2 min-h-[240px]">
        {list.map((a, i) => (
          <div key={a.id} id={`command-${a.id}`} role="option" aria-selected={i === at} data-command={a.id}>
            <ActionRow action={{ ...a, testId: undefined }} onDone={onClose} highlighted={i === at} />
          </div>
        ))}
      </div>
      {list.length === 0 && <p role="status" className="-mt-[240px] min-h-[240px] py-8 text-center text-sm text-mute">찾는 기능이 없습니다.</p>}
    </Sheet>
  );
}
