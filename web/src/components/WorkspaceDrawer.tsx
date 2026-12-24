import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialogA11y } from '../lib/useDialogA11y';
import { useSheetDrag } from '../lib/useSheetDrag';
import type { ViewportMode } from '../lib/useViewport';

export type DrawerTab = 'inspector' | 'harness';

/** 1024px 미만에서 부품 설정과 AI 승인을 여는 창. PC에서는 오른쪽 패널이 대신한다. */
export function WorkspaceDrawer({ open, viewportMode, activeTab, onClose, children }: { open: boolean; viewportMode: Exclude<ViewportMode, 'desktop'>; activeTab: DrawerTab; onClose: () => void; children: ReactNode }) {
  const { containerRef, closeButtonRef } = useDialogA11y(open, onClose, true);
  const { sheetStyle, handleProps } = useSheetDrag(onClose);
  if (!open) return null;

  const tablet = viewportMode === 'tablet';
  const title = activeTab === 'inspector' ? '부품 설정' : 'AI 자동 개선';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={tablet ? 'workspace-drawer' : 'workspace-bottom-sheet'}
      data-drawer-mode={tablet ? 'slide-over' : 'bottom-sheet'}
      className={`fixed inset-0 z-40 flex bg-bg/70 ${tablet ? 'justify-end' : 'flex-col justify-end'}`}
      onClick={onClose}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={tablet ? undefined : sheetStyle}
        className={`flex min-h-0 flex-col overflow-hidden border-line-strong bg-panel shadow-2xl outline-none safe-pb ${tablet ? 'fly-enter h-full w-[384px] max-w-[88vw] border-l' : 'sheet-enter max-h-[85dvh] w-full rounded-t-[14px] border-t'}`}
      >
        {!tablet && (
          <div className="flex shrink-0 cursor-grab justify-center pb-1 pt-2.5" {...handleProps}>
            <span className="h-1.5 w-11 rounded-full bg-line-strong" aria-hidden="true" />
          </div>
        )}
        <div className="flex shrink-0 items-center justify-between border-b border-line py-1 pl-4 pr-2">
          <h2 className="text-[15px] font-bold text-fg">{title}</h2>
          <button ref={closeButtonRef} type="button" data-testid="drawer-close-btn" onClick={onClose} aria-label={`${title} 닫기`} className="grid h-11 w-11 place-items-center rounded-btn text-mute hover:bg-btn-hover hover:text-fg">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}
