import { X } from 'lucide-react';

export const GUIDE_BANNER_STORAGE_KEY = 'archsim:guide-banner-dismissed:v1';

interface GuideBannerProps {
  visible: boolean;
  onDismiss: () => void;
}

export function GuideBanner({ visible, onDismiss }: GuideBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="빠른 시작 가이드"
      data-testid="guide-banner"
      className="flex shrink-0 items-center justify-between gap-2 border-b border-sky-500/20 bg-[#0d1724] px-2.5 py-1 text-xs text-slate-200 sm:px-3 sm:py-1.5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        <span className="shrink-0 rounded bg-sky-500/18 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
          30초 가이드
        </span>
        <p className="truncate text-[11px] text-slate-200 sm:text-xs">
          <span className="hidden sm:inline">
            1. 프리셋 선택 → 2. 슬라이더 조절 또는 노드 클릭(장애 주입) → 3. AI 자동 개선으로 전/후 비교
          </span>
          <span className="sm:hidden">
            1. 프리셋 → 2. 트래픽·Kill → 3. AI 개선 비교
          </span>
        </p>
      </div>
      <button
        type="button"
        data-testid="guide-banner-close"
        onClick={onDismiss}
        aria-label="가이드 배너 닫기"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
