import { useEffect, useRef } from 'react';

/** 겹쳐 열린 창 중 맨 위 창만 Escape에 반응하게 한다. */
const openDialogs: symbol[] = [];

/**
 * Escape로 닫기, 처음 초점, 닫은 뒤 초점 복귀, (modal일 때) Tab 가두기.
 */
export function useDialogA11y(open: boolean, onClose: () => void, modal = false) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const id = Symbol('dialog');
    openDialogs.push(id);
    const box = containerRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = window.requestAnimationFrame(() => {
      if (containerRef.current?.contains(document.activeElement)) return;
      (closeButtonRef.current ?? containerRef.current)?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (openDialogs.at(-1) !== id) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (!modal || e.key !== 'Tab' || !containerRef.current) return;
      const items = [...containerRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]')];
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      openDialogs.splice(openDialogs.indexOf(id), 1);
      // 바깥의 다른 버튼을 눌러 닫혔으면 그 초점을 뺏지 않는다.
      const now = document.activeElement;
      if (now && now !== document.body && now.isConnected && !box?.contains(now)) return;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [open, modal]);

  return { containerRef, closeButtonRef };
}
