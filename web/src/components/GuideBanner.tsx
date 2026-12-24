import { X } from 'lucide-react';

export const GUIDE_BANNER_STORAGE_KEY = 'archsim:guide-banner-dismissed:v1';

/** 첫 방문 안내. 패널 맨 위의 한 줄이고, 닫으면 다시 나오지 않는다. */
export function GuideBanner({ visible, onDismiss, onOpenHow }: { visible: boolean; onDismiss: () => void; onOpenHow: () => void }) {
  if (!visible) return null;
  return (
    <div role="region" aria-label="처음 안내" data-testid="guide-banner" className="flex min-h-10 items-center border-b border-line bg-btn pl-4 pr-1 text-xs">
      <p className="min-w-0 flex-1 truncate text-fg">질문을 하나 눌러 보세요.</p>
      <button type="button" onClick={onOpenHow} className="min-h-10 shrink-0 rounded-btn px-2 font-semibold text-fg underline underline-offset-4">
        작동 원리
      </button>
      <button type="button" data-testid="guide-banner-close" onClick={onDismiss} aria-label="안내 닫기" className="grid h-10 w-10 shrink-0 place-items-center rounded-btn text-mute hover:text-fg">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
