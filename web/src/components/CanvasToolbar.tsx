import { ArrowDownUp, ArrowLeftRight, Maximize, Minus, Plus, Power, Undo2, Wand2 } from 'lucide-react';
import type { LaneDirection } from '../lib/lanes';
import { FlowLegend } from './FlowPath';
import { Button, Tip } from './ui';

interface CanvasToolbarProps {
  direction: LaneDirection;
  killedCount: number;
  canUndo: boolean;
  onAddNode: () => void;
  onResetKilled: () => void;
  onUndo: () => void;
  onRelayout: () => void;
  onToggleDirection: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

/** 캔버스 아래 줄: 선 범례와 편집, 보기 도구 */
export function CanvasToolbar({ direction, killedCount, canUndo, onAddNode, onResetKilled, onUndo, onRelayout, onToggleDirection, onZoomIn, onZoomOut, onFit }: CanvasToolbarProps) {
  const turn = direction === 'LR' ? '위에서 아래로 정렬' : '왼쪽에서 오른쪽으로 정렬';
  const tools = [
    { label: '되돌리기', icon: Undo2, run: onUndo, disabled: !canUndo, testId: 'canvas-undo' },
    { label: '자동 정렬', icon: Wand2, run: onRelayout, testId: 'canvas-relayout' },
    { label: turn, icon: direction === 'LR' ? ArrowDownUp : ArrowLeftRight, run: onToggleDirection, testId: 'layout-dir-toggle' },
    { label: '축소', icon: Minus, run: onZoomOut, testId: 'canvas-zoom-out' },
    { label: '확대', icon: Plus, run: onZoomIn, testId: 'canvas-zoom-in' },
    { label: '화면 맞춤', icon: Maximize, run: onFit, testId: 'canvas-fit-view' },
  ];
  return (
    <div data-testid="canvas-toolbar" className="flex min-h-[52px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line bg-rail px-3 py-1.5">
      <FlowLegend />
      <div className="ml-auto flex flex-wrap items-center gap-1">
        <Button icon={Plus} onClick={onAddNode} data-testid="canvas-add-node">
          부품 추가
        </Button>
        <Button icon={Power} onClick={onResetKilled} disabled={killedCount === 0} data-testid="canvas-reset-killed">
          모두 켜기
        </Button>
        {tools.map((t) => (
          <Tip key={t.testId} text={t.label} side="top" align="end">
            <Button size="icon" variant="ghost" icon={t.icon} aria-label={t.label} onClick={t.run} disabled={t.disabled} data-testid={t.testId} />
          </Tip>
        ))}
      </div>
    </div>
  );
}
