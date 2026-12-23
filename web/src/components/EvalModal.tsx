import { ShieldCheck, X } from 'lucide-react';
import { useDialogA11y } from '../lib/useDialogA11y';
import { EvalTrustPanel } from './EvalTrustPanel';

interface EvalModalProps {
  open: boolean;
  onClose: () => void;
}

export function EvalModal({ open, onClose }: EvalModalProps) {
  const { containerRef, closeButtonRef } = useDialogA11y(open, onClose);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="eval-modal-title"
      data-testid="eval-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0e1520] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 id="eval-modal-title" className="text-sm font-bold text-slate-100">
              AI 신뢰 · Eval 평가 리포트
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="AI Eval 모달 닫기"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <EvalTrustPanel />
        </div>
      </div>
    </div>
  );
}
