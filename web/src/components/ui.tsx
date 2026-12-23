import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, type LucideIcon, X } from 'lucide-react';
import type { AppAction } from '../lib/actions';
import { useDialogA11y } from '../lib/useDialogA11y';
import { useSheetDrag } from '../lib/useSheetDrag';

export function Tip({ text, side = 'bottom', align = 'center', className = '', children }: { text: string; side?: 'top' | 'bottom'; align?: 'start' | 'center' | 'end'; className?: string; children: ReactNode }) {
  return (
    <span className={`tip ${className}`} data-side={side} data-align={align}>
      {children}
      <span role="tooltip">{text}</span>
    </span>
  );
}

const rowClass = 'flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-raised focus-visible:bg-raised disabled:opacity-45 disabled:hover:bg-transparent';

/** 메뉴·시트·검색이 같은 모양으로 쓰는 동작 한 줄 */
export function ActionRow({ action, role, onDone, highlighted }: { action: AppAction; role?: 'menuitem' | 'option'; onDone: () => void; highlighted?: boolean }) {
  const Icon = action.icon;
  const body = (
    <>
      <Icon className={`h-[18px] w-[18px] shrink-0 ${action.active ? 'text-chalk' : 'text-sky-300'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${action.active ? 'text-chalk' : 'text-slate-100'}`}>{action.label}</span>
        {action.hint && <span className="block text-2xs text-slate-400">{action.hint}</span>}
      </span>
      {action.href && <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" aria-label="새 탭에서 열림" />}
    </>
  );
  const common = { role, 'data-testid': action.testId, className: `${rowClass} ${highlighted ? 'bg-raised' : ''}` };
  if (action.href) {
    return (
      <a {...common} href={action.href} target="_blank" rel="noopener noreferrer" onClick={onDone}>
        {body}
      </a>
    );
  }
  return (
    <button
      {...common}
      type="button"
      disabled={action.disabled}
      aria-current={action.active || undefined}
      onClick={() => {
        onDone();
        action.run?.();
      }}
    >
      {body}
    </button>
  );
}

export interface MenuSection {
  title?: string;
  actions: AppAction[];
}

export function Menu({ label, icon: Icon, sections, testId, triggerClassName = '', tip }: { label: string; icon?: LucideIcon; sections: MenuSection[]; testId: string; triggerClassName?: string; tip?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const items = () => [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];
    items()[0]?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        setOpen(false);
        if (e.key === 'Escape') triggerRef.current?.focus();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      list[next]?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      data-testid={testId}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      onClick={() => setOpen((v) => !v)}
      className={`inline-flex h-10 min-w-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-slate-100 hover:bg-raised aria-expanded:bg-raised ${triggerClassName}`}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />}
      <span className="truncate">{label}</span>
      <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );

  return (
    <div ref={rootRef} className="relative min-w-0">
      {tip ? <Tip text={tip}>{trigger}</Tip> : trigger}
      {open && (
        <div id={menuId} role="menu" aria-label={label} className="absolute left-0 top-full z-50 mt-1.5 max-h-[72dvh] w-[min(310px,calc(100vw-64px))] overflow-y-auto rounded-xl border border-slate-700 bg-panel p-1.5 shadow-2xl">
          {sections.map((section, i) => (
            <div key={section.title ?? i} role="group" aria-label={section.title} className={i > 0 ? 'mt-1.5 border-t border-slate-800 pt-1.5' : ''}>
              {section.title && <div className="px-3 pb-1 pt-1.5 text-2xs text-slate-400">{section.title}</div>}
              {section.actions.map((a) => (
                <ActionRow key={a.id} action={a} role="menuitem" onDone={() => setOpen(false)} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 넓은 화면에서는 가운데 창, 휴대폰에서는 바텀시트 */
export function Sheet({ open, title, description, onClose, testId, width = 'max-w-xl', children, footer }: { open: boolean; title: string; description?: string; onClose: () => void; testId: string; width?: string; children: ReactNode; footer?: ReactNode }) {
  const { containerRef, closeButtonRef } = useDialogA11y(open, onClose, true);
  const { sheetStyle, handleProps } = useSheetDrag(onClose);
  const titleId = useId();
  if (!open) return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testId} className="fixed inset-0 z-50 flex items-end justify-center bg-page/75 sm:items-center sm:p-5" onClick={onClose}>
      <div
        ref={containerRef}
        tabIndex={-1}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className={`sheet-enter flex max-h-[88dvh] w-full ${width} flex-col overflow-hidden rounded-t-2xl border border-slate-700 bg-panel shadow-2xl outline-none safe-pb sm:rounded-xl`}
      >
        <div className="flex shrink-0 cursor-grab justify-center pb-1 pt-2.5 sm:hidden" {...handleProps}>
          <span className="h-1.5 w-11 rounded-full bg-slate-600" aria-hidden="true" />
        </div>
        <div className="flex shrink-0 items-start justify-between gap-3 px-4 pb-3 pt-1.5 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold leading-snug text-slate-50">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-slate-300">{description}</p>}
          </div>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label={`${title} 닫기`} className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-raised">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-5">{children}</div>
        {footer && <div className="shrink-0 border-t border-slate-800 px-4 py-3 sm:px-5">{footer}</div>}
      </div>
    </div>
  );
}
