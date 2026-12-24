import { type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Loader2, type LucideIcon, TriangleAlert, X } from 'lucide-react';
import type { AppAction } from '../lib/actions';
import { useDialogA11y } from '../lib/useDialogA11y';
import { useSheetDrag } from '../lib/useSheetDrag';

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'revive' | 'krr';
/** busy: 처리 중, done: 완료, failed: 실패 */
export type ButtonState = 'idle' | 'busy' | 'done' | 'failed';
interface ButtonLook {
  variant?: ButtonVariant;
  size?: 'md' | 'lg' | 'icon';
  icon?: LucideIcon;
}
const buttonClass = ({ variant = 'default', size = 'md' }: ButtonLook, extra = '') => ['btn', variant !== 'default' && `btn-${variant}`, size !== 'md' && `btn-${size}`, extra].filter(Boolean).join(' ');

/** 모든 버튼의 바탕. `primary`는 한 화면에 하나만 쓴다. */
export function Button({ variant, size, icon: Icon, state = 'idle', className, children, disabled, ref, ...rest }: ButtonLook & { state?: ButtonState; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const Shown = state === 'busy' ? Loader2 : state === 'done' ? Check : state === 'failed' ? TriangleAlert : Icon;
  return (
    <button ref={ref} type="button" {...rest} disabled={disabled || state === 'busy'} aria-busy={state === 'busy' || undefined} data-state={state === 'idle' ? undefined : state} className={buttonClass({ variant, size }, className)}>
      {Shown && <Shown className={state === 'busy' ? 'animate-spin' : undefined} aria-hidden="true" />}
      {children}
    </button>
  );
}

/** 버튼 모양의 링크. `external`이면 새 탭으로 연다. */
export function ButtonLink({ variant, size, icon: Icon, external = false, className, children, ref, ...rest }: ButtonLook & { external?: boolean; ref?: Ref<HTMLAnchorElement> } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a ref={ref} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...rest} className={buttonClass({ variant, size }, className)}>
      {Icon && <Icon aria-hidden="true" />}
      {children}
    </a>
  );
}

export function Tip({ text, side = 'bottom', align = 'center', className = '', children }: { text: string; side?: 'top' | 'bottom'; align?: 'start' | 'center' | 'end'; className?: string; children: ReactNode }) {
  return (
    <span className={`tip ${className}`} data-side={side} data-align={align}>
      {children}
      <span role="tooltip">{text}</span>
    </span>
  );
}

const rowClass = 'flex min-h-[48px] w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-btn-hover focus-visible:bg-btn-hover disabled:opacity-45 disabled:hover:bg-transparent';

/** 메뉴·시트·검색이 같은 모양으로 쓰는 동작 한 줄 */
export function ActionRow({ action, role, onDone, highlighted }: { action: AppAction; role?: 'menuitem' | 'option'; onDone: () => void; highlighted?: boolean }) {
  const Icon = action.icon;
  const body = (
    <>
      <Icon className={`h-[18px] w-[18px] shrink-0 ${action.active ? 'text-ok-fg' : 'text-mute'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${action.active ? 'text-ok-fg' : 'text-fg'}`}>{action.label}</span>
        {action.hint && <span className="block text-2xs text-mute">{action.hint}</span>}
      </span>
      {action.href && <ExternalLink className="h-4 w-4 shrink-0 text-mute" aria-label="새 탭에서 열림" />}
    </>
  );
  const common = { role, 'data-testid': action.testId, className: `${rowClass} ${highlighted ? 'bg-btn-hover' : ''}` };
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
      className={`inline-flex h-10 min-w-0 items-center gap-1.5 rounded-btn border border-line bg-btn px-2.5 text-sm font-semibold text-fg hover:border-line-strong hover:bg-btn-hover aria-expanded:bg-btn-hover ${triggerClassName}`}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0 text-mute" aria-hidden="true" />}
      <span className="truncate">{label}</span>
      <ChevronDown className={`h-4 w-4 shrink-0 text-mute ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );

  return (
    <div ref={rootRef} className="relative min-w-0">
      {tip ? <Tip text={tip}>{trigger}</Tip> : trigger}
      {open && (
        <div id={menuId} role="menu" aria-label={label} className="absolute left-0 top-full z-50 mt-1.5 max-h-[72dvh] w-[min(310px,calc(100vw-64px))] overflow-y-auto fly-enter rounded-[10px] border border-line-strong bg-card p-1.5 shadow-2xl">
          {sections.map((section, i) => (
            <div key={section.title ?? i} role="group" aria-label={section.title} className={i > 0 ? 'mt-1.5 border-t border-line pt-1.5' : ''}>
              {section.title && <div className="px-3 pb-1 pt-1.5 text-2xs text-mute">{section.title}</div>}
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
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testId} className="fixed inset-0 z-50 flex items-end justify-center bg-bg/75 sm:items-center sm:p-5" onClick={onClose}>
      <div
        ref={containerRef}
        tabIndex={-1}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className={`sheet-enter flex max-h-[88dvh] w-full ${width} flex-col overflow-hidden rounded-t-[14px] border border-line-strong bg-card shadow-2xl outline-none safe-pb sm:rounded-[10px]`}
      >
        <div className="flex shrink-0 cursor-grab justify-center pb-1 pt-2.5 sm:hidden" {...handleProps}>
          <span className="h-1.5 w-11 rounded-full bg-line-strong" aria-hidden="true" />
        </div>
        <div className="flex shrink-0 items-start justify-between gap-3 px-4 pb-3 pt-1.5 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold leading-snug text-fg">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-mute">{description}</p>}
          </div>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label={`${title} 닫기`} className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-mute hover:bg-btn-hover hover:text-fg">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-5">{children}</div>
        {footer && <div className="shrink-0 border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
      </div>
    </div>
  );
}
