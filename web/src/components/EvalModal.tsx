import { EvalTrustPanel } from './EvalTrustPanel';
import { Sheet } from './ui';

export function EvalModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="AI 평가 결과" description="정해 둔 상황 28개로 AI와 계산 엔진을 반복 채점합니다." onClose={onClose} testId="eval-modal" width="max-w-2xl">
      <EvalTrustPanel />
    </Sheet>
  );
}
