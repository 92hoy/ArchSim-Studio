import type { ReactNode } from 'react';
import { Sparkles, Wrench, X } from 'lucide-react';
import { useDialogA11y } from '../lib/useDialogA11y';
import type { ViewportMode } from '../lib/useViewport';

export type DrawerTab = 'inspector' | 'harness';

interface WorkspaceDrawerProps {
  open: boolean;
  viewportMode: ViewportMode;
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  onClose: () => void;
  children: ReactNode;
}

export function WorkspaceDrawer({
  open,
  viewportMode,
  activeTab,
  onChangeTab,
  onClose,
  children,
}: WorkspaceDrawerProps) {
  const { containerRef, closeButtonRef } = useDialogA11y(open, onClose);

  if (!open) return null;

  const isDesktop = viewportMode === 'desktop';
  const isTablet = viewportMode === 'tablet';
  const isMobile = viewportMode === 'mobile';

  const headerBar = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0d141f] px-2.5 py-2">
      <div role="tablist" aria-label="드로어 패널 전환" className="grid flex-1 grid-cols-2 gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'inspector'}
          data-testid="drawer-tab-inspector"
          onClick={() => onChangeTab('inspector')}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors ${
            activeTab === 'inspector'
              ? 'border border-sky-500/40 bg-sky-500/18 text-sky-200'
              : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
          }`}
        >
          <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>인스펙터</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'harness'}
          data-testid="drawer-tab-harness"
          onClick={() => onChangeTab('harness')}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors ${
            activeTab === 'harness'
              ? 'border border-emerald-500/40 bg-emerald-500/18 text-emerald-200'
              : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>AI 자동 개선</span>
        </button>
      </div>

      <button
        ref={closeButtonRef}
        type="button"
        data-testid="drawer-close-btn"
        onClick={onClose}
        aria-label="패널 닫기"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  // Desktop (>= 1024px): Docked right drawer beside canvas
  if (isDesktop) {
    return (
      <aside
        ref={containerRef}
        tabIndex={-1}
        role="complementary"
        aria-label={activeTab === 'inspector' ? '노드 인스펙터 드로어' : 'AI 자동 개선 드로어'}
        data-testid="workspace-drawer"
        data-drawer-mode="docked"
        className="flex h-full min-h-0 w-[364px] xl:w-[392px] shrink-0 flex-col border-l border-slate-800/90 bg-[#0c121b] outline-none"
      >
        {headerBar}
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </aside>
    );
  }

  // Tablet (768~1023px): Slide-over right drawer overlay (preserves canvas size)
  if (isTablet) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeTab === 'inspector' ? '노드 인스펙터' : 'AI 자동 개선'}
        data-testid="workspace-drawer"
        data-drawer-mode="slide-over"
        className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]"
        onClick={onClose}
      >
        <div
          ref={containerRef}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          className="flex h-full min-h-0 w-[384px] max-w-[88vw] flex-col border-l border-slate-700/80 bg-[#0c121b] shadow-2xl outline-none"
        >
          {headerBar}
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </div>
      </div>
    );
  }

  // Mobile (< 768px): Bottom Sheet overlay (canvas size stays 100% unchanged!)
  if (isMobile) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeTab === 'inspector' ? '노드 인스펙터 바텀 시트' : 'AI 자동 개선 바텀 시트'}
        data-testid="workspace-bottom-sheet"
        data-drawer-mode="bottom-sheet"
        className="fixed inset-0 z-40 flex flex-col justify-end bg-black/60 backdrop-blur-[1px]"
        onClick={onClose}
      >
        <div
          ref={containerRef}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/80 bg-[#0c121b] shadow-2xl safe-pb outline-none"
        >
          <div className="flex shrink-0 justify-center pt-2 pb-1">
            <span className="h-1 w-10 rounded-full bg-slate-700" aria-hidden="true" />
          </div>
          {headerBar}
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </div>
      </div>
    );
  }

  return null;
}
