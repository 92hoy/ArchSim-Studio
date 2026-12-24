import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './useViewport';

export const TWEEN_MS = 380;

const IN_TEST = (import.meta as { env?: { MODE?: string } }).env?.MODE === 'test';

/** 이전 값에서 새 값으로 움직인다. 움직임을 줄인 환경과 테스트 환경에서는 바로 최종 값이다. */
export function useTween(target: number, enabled: boolean): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  const on = enabled && !IN_TEST && !prefersReducedMotion();

  useEffect(() => {
    if (!on || current.current === target) {
      current.current = target;
      setValue(target);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.min(1, Math.max(0, (now - start) / TWEEN_MS));
      current.current = k === 1 ? target : from + (target - from) * (1 - (1 - k) ** 3);
      setValue(current.current);
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, on]);

  return on ? value : target;
}
