import type { HarnessRun } from '@shared/api/contracts';

export type StepStatus = 'pending' | 'active' | 'done' | 'failed';

export interface HarnessStepperItem {
  id: 'diagnose' | 'rag' | 'approval' | 'verified';
  stepNumber: 1 | 2 | 3 | 4;
  label: string;
  status: StepStatus;
}

export type PendingHarnessAction = 'starting' | 'approving' | 'rejecting' | null;

/**
 * Derives the 4-stage Harness stepper strictly from actual run state and steps.
 * Incomplete stages are NEVER marked as 'done'.
 */
export function computeHarnessStepper(
  run: HarnessRun | null,
  pendingAction: PendingHarnessAction,
): HarnessStepperItem[] {
  const base: HarnessStepperItem[] = [
    { id: 'diagnose', stepNumber: 1, label: '진단', status: 'pending' },
    { id: 'rag', stepNumber: 2, label: '근거 검색', status: 'pending' },
    { id: 'approval', stepNumber: 3, label: '승인 대기', status: 'pending' },
    { id: 'verified', stepNumber: 4, label: '검증 완료', status: 'pending' },
  ];

  if (pendingAction === 'starting') {
    base[0]!.status = 'active';
    return base;
  }

  if (!run) {
    return base;
  }

  if (pendingAction === 'approving' && run.state === 'AWAITING_APPROVAL') {
    base[0]!.status = 'done';
    base[1]!.status = 'done';
    base[2]!.status = 'done';
    base[3]!.status = 'active';
    return base;
  }

  switch (run.state) {
    case 'DIAGNOSING':
      base[0]!.status = 'active';
      return base;

    case 'ANALYZING_RAG':
    case 'PROPOSING_PATCH':
      base[0]!.status = 'done';
      base[1]!.status = 'active';
      return base;

    case 'AWAITING_APPROVAL':
      base[0]!.status = 'done';
      base[1]!.status = 'done';
      base[2]!.status = 'active';
      return base;

    case 'APPLYING_AND_RESIMULATING':
      base[0]!.status = 'done';
      base[1]!.status = 'done';
      base[2]!.status = 'done';
      base[3]!.status = 'active';
      return base;

    case 'VERIFIED':
      base[0]!.status = 'done';
      base[1]!.status = 'done';
      base[2]!.status = 'done';
      base[3]!.status = 'done';
      return base;

    case 'ROLLING_BACK':
    case 'RETRYING':
      base[0]!.status = 'done';
      base[1]!.status = 'active';
      base[2]!.status = 'pending';
      base[3]!.status = 'pending';
      return base;

    case 'FAILED_SAFE': {
      const states = new Set(run.steps.map((s) => s.state));
      const reachedApproval = states.has('AWAITING_APPROVAL') || run.patch !== null;
      const reachedApplying = states.has('APPLYING_AND_RESIMULATING') || states.has('ROLLING_BACK');
      const reachedRag = states.has('ANALYZING_RAG') || states.has('PROPOSING_PATCH') || run.sources.length > 0;
      const reachedDiagnose = states.has('DIAGNOSING') || run.diagnoses.length > 0;

      if (reachedApplying) {
        base[0]!.status = 'done';
        base[1]!.status = 'done';
        base[2]!.status = 'done';
        base[3]!.status = 'failed';
      } else if (reachedApproval) {
        base[0]!.status = 'done';
        base[1]!.status = 'done';
        base[2]!.status = 'failed';
      } else if (reachedRag) {
        base[0]!.status = 'done';
        base[1]!.status = 'failed';
      } else if (reachedDiagnose) {
        base[0]!.status = 'failed';
      } else {
        base[0]!.status = 'failed';
      }
      return base;
    }
  }
}
