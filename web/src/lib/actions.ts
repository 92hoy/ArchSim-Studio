import type { LucideIcon } from 'lucide-react';
import type { LaneTone } from './lanes';

/** 메뉴 줄에서 펼쳐지는 메뉴 */
export type FlyId = 'design' | 'add' | 'ai' | 'save' | 'share' | 'mcp';

/** 메뉴 줄, 펼침 메뉴, 캔버스 아래 줄, 빠른 검색이 함께 쓰는 동작 목록의 한 항목 */
export interface AppAction {
  id: string;
  /** 화면에서 이 동작이 놓이는 자리. rail은 메뉴 줄, tools는 캔버스 아래 줄이다. */
  place: Exclude<FlyId, 'add'> | 'rail' | 'tools' | 'command';
  label: string;
  hint?: string;
  icon: LucideIcon;
  tone?: LaneTone | 'krr';
  run?: () => void;
  href?: string;
  testId?: string;
  active?: boolean;
  disabled?: boolean;
}
