import type { LucideIcon } from 'lucide-react';

/** 헤더 메뉴, 휴대폰 전체 메뉴, 빠른 검색이 함께 쓰는 동작 목록의 한 항목 */
export interface AppAction {
  id: string;
  group: 'preset' | 'design' | 'file' | 'ai' | 'link';
  label: string;
  hint?: string;
  icon: LucideIcon;
  run?: () => void;
  href?: string;
  testId?: string;
  active?: boolean;
  disabled?: boolean;
}
