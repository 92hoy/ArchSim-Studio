import { createContext, useContext, useSyncExternalStore } from 'react';
import type { ArchSpec } from '@shared/dsl';
import { neighborsOf } from '../lib/flow';
import type { LaneLayout, Point } from '../lib/lanes';

export interface Scene {
  spec: ArchSpec;
  layout: LaneLayout;
  positions: Record<string, Point>;
}

/**
 * 캔버스 안에서 카드와 선이 함께 보는 작은 store.
 * - focusId: 올리거나 초점을 두거나 고른 부품. 바뀌면 흐려지거나 돌아오는 카드와 선만 다시 그린다.
 * - routes: 선을 모두 다시 이어야 할 때 늘어나는 번호. 끄는 동안에는 늘리지 않는다.
 */
export function createCanvasScene(initial: Scene) {
  const listeners = new Set<() => void>();
  let focusId: string | null = null;
  let near: Set<string> | null = null;
  let routes = 0;
  const emit = () => listeners.forEach((l) => l());
  const store = {
    current: initial,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    focus(id: string | null) {
      focusId = id !== null && store.current.spec.nodes.some((n) => n.id === id) ? id : null;
      near = focusId === null ? null : neighborsOf(store.current.spec, focusId);
      emit();
    },
    reroute() {
      routes += 1;
      emit();
    },
    routes: () => routes,
    nodeFaded: (id: string) => near !== null && !near.has(id),
    edgeFaded: (source: string, target: string) => focusId !== null && source !== focusId && target !== focusId,
  };
  return store;
}
export type CanvasScene = ReturnType<typeof createCanvasScene>;

export const CanvasSceneContext = createContext<CanvasScene | null>(null);

export function useCanvasScene(): CanvasScene {
  const scene = useContext(CanvasSceneContext);
  if (!scene) throw new Error('CanvasSceneContext가 필요합니다.');
  return scene;
}

export function useSceneValue<T extends boolean | number>(read: (scene: CanvasScene) => T): T {
  const scene = useCanvasScene();
  return useSyncExternalStore(scene.subscribe, () => read(scene));
}
