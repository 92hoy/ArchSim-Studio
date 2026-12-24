import { CircleQuestionMark, FolderOpen, GitFork, Link2, type LucideIcon, Plug, Plus, Radio, Shapes, Sparkles } from 'lucide-react';
import type { FlyId } from '../lib/actions';
import { GITHUB_URL, KRR_PULSE_URL } from '../lib/links';

interface SideRailProps {
  /** 가로로 놓는 좁은 화면에서는 KRR Pulse가 맨 앞이다 */
  horizontal: boolean;
  open: FlyId | null;
  howOpen: boolean;
  onOpen: (id: FlyId) => void;
  onOpenHow: () => void;
}

const FLIES: { id: FlyId; label: string; icon: LucideIcon; testId: string; action?: string }[] = [
  { id: 'design', label: '설계도', icon: Shapes, testId: 'design-menu-trigger' },
  { id: 'add', label: '부품 추가', icon: Plus, testId: 'open-add-node', action: 'add-node' },
  { id: 'ai', label: 'AI 도구', icon: Sparkles, testId: 'ai-menu-trigger' },
  { id: 'save', label: '저장', icon: FolderOpen, testId: 'save-menu-trigger' },
  { id: 'share', label: '공유', icon: Link2, testId: 'share-menu-trigger' },
  { id: 'mcp', label: 'MCP', icon: Plug, testId: 'link-menu-trigger' },
];

/** 모든 기능의 입구. PC에서는 왼쪽에 세로로, 좁은 화면에서는 헤더 아래에 가로로 언제나 보인다. */
export function SideRail({ horizontal, open, howOpen, onOpen, onOpenHow }: SideRailProps) {
  const krr = (
    <a key="krr" href={KRR_PULSE_URL} target="_blank" rel="noopener noreferrer" data-testid="krr-pulse-menu" data-action="krr" className="rail-item" data-tone="krr">
      <Radio aria-hidden="true" />
      KRR Pulse
    </a>
  );
  return (
    <nav aria-label="기능" data-testid="side-rail" data-horizontal={horizontal} className="studio-rail no-scrollbar">
      {horizontal && krr}
      {FLIES.map(({ id, label, icon: Icon, testId, action }) => (
        <button
          key={id}
          type="button"
          data-testid={testId}
          data-action={action}
          data-fly-trigger={id}
          aria-haspopup="dialog"
          aria-expanded={open === id}
          onClick={(e) => {
            // Safari는 버튼을 눌러도 초점을 주지 않아, 닫을 때 돌아올 곳을 직접 정한다.
            e.currentTarget.focus({ preventScroll: true });
            onOpen(id);
          }}
          className="rail-item"
        >
          <Icon aria-hidden="true" />
          {label}
        </button>
      ))}
      {!horizontal && krr}
      {!horizontal && <span className="flex-1" />}
      <button type="button" data-testid="open-how" data-action="how" aria-haspopup="dialog" aria-expanded={howOpen} onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          onOpenHow();
        }} className="rail-item">
        <CircleQuestionMark aria-hidden="true" />
        작동 원리
      </button>
      <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" data-testid="github-link" data-action="github" className="rail-item">
        <GitFork aria-hidden="true" />
        GitHub
      </a>
    </nav>
  );
}
