import { X } from 'lucide-react';

export const GUIDE_BANNER_STORAGE_KEY = 'archsim:guide-banner-dismissed:v1';

export function GuideBanner({ visible, onDismiss, onOpenHow }: { visible: boolean; onDismiss: () => void; onOpenHow: () => void }) {
  if (!visible) return null;
  return (
    <div role="region" aria-label="빠른 시작 가이드" data-testid="guide-banner" className="flex shrink-0 items-center gap-2 bg-paper py-1 pl-3 pr-1 text-ink lg:pl-4">
      <p className="min-w-0 flex-1 text-xs">
        <strong>위 질문을 하나 눌러 보세요.</strong>
        <span className="hidden md:inline"> 설계도에서 무엇이 먼저 무너지는지 바로 계산합니다. 답이 나쁘면 AI에게 고쳐 달라고 할 수 있습니다.</span>
      </p>
      <button type="button" onClick={onOpenHow} className="min-h-[40px] shrink-0 px-2 text-xs font-bold underline underline-offset-2">
        작동 원리
      </button>
      <button type="button" data-testid="guide-banner-close" onClick={onDismiss} aria-label="가이드 배너 닫기" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-ink/10">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
