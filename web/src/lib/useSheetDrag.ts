import { type PointerEvent, useRef, useState } from 'react';

const CLOSE_DISTANCE_PX = 90;

/** 바텀시트 손잡이를 아래로 끌어 닫는다. */
export function useSheetDrag(onClose: () => void) {
  const startY = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);

  const end = () => {
    if (startY.current === null) return;
    startY.current = null;
    if (offset > CLOSE_DISTANCE_PX) onClose();
    setOffset(0);
  };

  return {
    sheetStyle: offset > 0 ? { transform: `translateY(${offset}px)` } : undefined,
    handleProps: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        startY.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (startY.current !== null) setOffset(Math.max(0, e.clientY - startY.current));
      },
      onPointerUp: end,
      onPointerCancel: end,
      style: { touchAction: 'none' as const },
    },
  };
}
