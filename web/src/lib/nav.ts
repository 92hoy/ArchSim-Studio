import type { Experiment } from '@shared/simulator';
import { PRESET_IDS, type PresetId } from '@shared/dsl';

export const STUDIO_PATH = '/studio';
export type StudioScreen = 'patterns' | 'how' | 'mcp';
const SCREENS: readonly StudioScreen[] = ['patterns', 'how', 'mcp'];
const TRIES: readonly Experiment['id'][] = ['cache-down', 'db-down', 'traffic-10x', 'worker-down', 'find-limit'];

export interface StudioIntent {
  try?: Experiment['id'];
  preset?: PresetId;
  open?: StudioScreen;
}

export function studioUrl(intent: StudioIntent = {}): string {
  const q = new URLSearchParams(Object.entries(intent).filter(([, v]) => v)).toString();
  return q ? `${STUDIO_PATH}?${q}` : STUDIO_PATH;
}

/** 주소의 요청을 읽는다. 모르는 값은 버린다. 읽기만 하므로 여러 번 불러도 같다. */
export function readStudioIntent(search: string = window.location.search): StudioIntent {
  const q = new URLSearchParams(search);
  const known = <T extends string>(list: readonly T[], v: string | null) => list.find((x) => x === v);
  const out: StudioIntent = {};
  const t = known(TRIES, q.get('try'));
  const preset = known(PRESET_IDS, q.get('preset'));
  const open = known(SCREENS, q.get('open'));
  if (t) out.try = t;
  if (preset) out.preset = preset;
  if (open) out.open = open;
  return out;
}

/** 한 번 쓴 요청을 주소에서 지운다. 새로고침 때 다시 열리지 않는다. */
export function clearStudioIntent(): void {
  if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
}

/** 이미 공유된 `/#s=...` 링크는 해시를 지킨 채 스튜디오로 보낸다. */
export function resolveRoute(): 'home' | 'studio' {
  const { pathname, hash } = window.location;
  if (pathname.replace(/\/+$/, '') === STUDIO_PATH) return 'studio';
  if (hash.startsWith('#s=')) {
    window.history.replaceState(window.history.state, '', STUDIO_PATH + hash);
    return 'studio';
  }
  return 'home';
}

export const loadStudio = () => import('../App');
/** 대문 버튼에 마우스나 초점이 오면 부른다. */
export const preloadStudio = () => void loadStudio().catch(() => {});

type Listener = () => void;
const listeners = new Set<Listener>();
export function onNavigate(fn: Listener): () => void {
  listeners.add(fn);
  window.addEventListener('popstate', fn);
  window.addEventListener('hashchange', fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('popstate', fn);
    window.removeEventListener('hashchange', fn);
  };
}
export function navigate(url: string): void {
  window.history.pushState(null, '', url);
  for (const fn of listeners) fn();
}

/** 새 탭으로 열기 같은 브라우저 동작은 막지 않고, 평범한 왼쪽 클릭만 화면 안에서 옮긴다. */
export function followLink(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault: () => void }, url: string): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(url);
}
