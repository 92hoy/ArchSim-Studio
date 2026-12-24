import { ArrowLeftRight, Maximize, Minus, Plus, Power, Undo2, Wand2 } from 'lucide-react';
import type { LaneDirection } from '../lib/lanes';
import { FlowLegend } from './FlowPath';
import { Button, Tip } from './ui';

interface CanvasToolbarProps {
  direction: LaneDirection;
  killedCount: number;
  canUndo: boolean;
  addOpen: boolean;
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
export function CanvasToolbar({ direction, killedCount, canUndo, addOpen, onAddNode, onResetKilled, onUndo, onRelayout, onToggleDirection, onZoomIn, onZoomOut, onFit }: CanvasToolbarProps) {
  const tools = [
    { id: 'undo', label: '되돌리기', icon: Undo2, run: onUndo, disabled: !canUndo, testId: 'canvas-undo' },
    { id: 'relayout', label: '자동 정렬', icon: Wand2, run: onRelayout, testId: 'canvas-relayout' },
    { id: 'direction', label: direction === 'LR' ? '세로로 놓기' : '가로로 놓기', icon: ArrowLeftRight, run: onToggleDirection, testId: 'layout-dir-toggle' },
    { id: 'zoom-out', label: '축소', icon: Minus, run: onZoomOut, testId: 'canvas-zoom-out' },
    { id: 'zoom-in', label: '확대', icon: Plus, run: onZoomIn, testId: 'canvas-zoom-in' },
    { id: 'fit', label: '화면 맞춤', icon: Maximize, run: onFit, testId: 'canvas-fit-view' },
  ];
  return (
    <div data-testid="canvas-toolbar" className="flex min-h-[52px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line bg-rail px-3 py-1.5 lg:pl-4 lg:pr-2">
      <FlowLegend className="studio-legend" />
      <div className="studio-tools ml-auto flex flex-wrap items-center justify-end gap-1">
        <Button
          icon={Plus}
          data-testid="canvas-add-node"
          data-action="add-node"
          data-fly-trigger="add"
          aria-haspopup="dialog"
          aria-expanded={addOpen}
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            onAddNode();
          }}
        >
          부품 추가
        </Button>
        <Button icon={Power} onClick={onResetKilled} disabled={killedCount === 0} data-testid="canvas-reset-killed" data-action="reset">
          모두 켜기
        </Button>
        <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-line sm:block" />
        <span className="flex gap-[inherit]">
          {tools.map((t) => (
            <Tip key={t.testId} text={t.label} side="top" align="end">
              <Button size="icon" variant="ghost" icon={t.icon} aria-label={t.label} onClick={t.run} disabled={t.disabled} data-testid={t.testId} data-action={t.id} />
            </Tip>
          ))}
        </span>
      </div>
    </div>
  );
}
