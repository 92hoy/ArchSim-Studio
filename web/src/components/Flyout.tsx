import { type ReactNode, useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { AppAction } from '../lib/actions';
import { useDialogA11y } from '../lib/useDialogA11y';
import { Sheet } from './ui';

interface FlyoutProps {
  title: string;
  testId: string;
  /** 1024px 미만에서는 아래에서 올라오는 시트로 연다 */
  asSheet: boolean;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** 메뉴 줄 옆에 열리는 펼침 메뉴. 여는 버튼에는 `data-fly-trigger`를 단다. */
export function Flyout({ asSheet, ...props }: FlyoutProps) {
  if (!asSheet) return <Popover {...props} />;
  return (
    <Sheet open low title={props.title} onClose={props.onClose} testId={props.testId}>
      {props.children}
    </Sheet>
  );
}

function Popover({ title, testId, wide = false, onClose, children }: Omit<FlyoutProps, 'asSheet'>) {
  const { containerRef, closeButtonRef } = useDialogA11y(true, onClose, true);

  useEffect(() => {
    const box = containerRef.current;
    (box?.querySelector<HTMLElement>('[data-fly-body] :is(a[href], button:not([disabled]), input)') ?? closeButtonRef.current)?.focus({ preventScroll: true });
    // 누를 때가 아니라 뗄 때 닫아야 누른 곳으로 초점이 옮겨 간 뒤에 되돌릴 수 있다.
    const onUp = (e: PointerEvent) => {
      const at = e.target as Element | null;
      if (!at || box?.contains(at) || at.closest?.('[data-fly-trigger]')) return;
      onClose();
    };
    document.addEventListener('pointerup', onUp, true);
    return () => document.removeEventListener('pointerup', onUp, true);
  }, [containerRef, closeButtonRef, onClose]);

  return (
    <div ref={containerRef} role="dialog" aria-label={title} data-testid={testId} data-wide={wide} tabIndex={-1} className="studio-fly fly-enter">
      <div className="flex items-center justify-between py-1.5 pl-4 pr-1.5">
        <h2 className="text-[15px] font-bold text-fg">{title}</h2>
        <button ref={closeButtonRef} type="button" aria-label={`${title} 닫기`} onClick={onClose} className="grid h-10 w-10 place-items-center rounded-btn text-mute hover:bg-btn-hover hover:text-fg">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
      <div data-fly-body>{children}</div>
    </div>
  );
}

/** 펼침 메뉴의 동작 목록 */
export function FlyList({ actions, onDone }: { actions: AppAction[]; onDone: () => void }) {
  return (
    <ul className="-mx-2 pb-2 lg:mx-0 lg:px-2">
      {actions.map((a) => {
        const Icon = a.icon;
        const body = (
          <>
            <span className="fly-chip" aria-hidden="true">
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-fg">{a.label}</span>
              {a.hint && <span className="block text-2xs text-mute">{a.hint}</span>}
            </span>
            {a.active && <span className="shrink-0 text-2xs font-semibold text-ok-fg">보는 중</span>}
            {a.href && <ExternalLink className="h-4 w-4 shrink-0 text-mute" aria-label="새 탭에서 열림" />}
          </>
        );
        const common = { 'data-action': a.id, 'data-testid': a.testId, className: `fly-row ${a.tone ? `tone-${a.tone}` : ''}` };
        return (
          <li key={a.id}>
            {a.href ? (
              <a {...common} href={a.href} target="_blank" rel="noopener noreferrer" onClick={onDone}>
                {body}
              </a>
            ) : (
              <button
                {...common}
                type="button"
                disabled={a.disabled}
                aria-current={a.active || undefined}
                onClick={() => {
                  onDone();
                  a.run?.();
                }}
              >
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
