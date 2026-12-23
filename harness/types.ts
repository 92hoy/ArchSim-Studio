import type { Diagnosis, HarnessRun, HarnessState, HarnessStep, RagSource } from '@shared/api/contracts';
import type { ArchPatch, ArchSpec, ValidationIssue, Workload } from '@shared/dsl';

export interface HarnessInput {
  spec: ArchSpec;
  workload: Workload;
  killed: string[];
}

export interface PreviousFailure {
  patch: ArchPatch;
  reasons: string[];
}

export interface ProposalRequest extends HarnessInput {
  diagnoses: Diagnosis[];
  sources: RagSource[];
  /** 같은 시도 안에서 직전 출력이 어긴 규칙 */
  issues: ValidationIssue[];
  /** 롤백된 직전 시도 */
  previousFailure: PreviousFailure | null;
}

export interface HarnessStore {
  create(run: HarnessRun, step: HarnessStep): Promise<void>;
  /** run 갱신과 단계 로그 추가를 원자적으로 수행한다. tokenHash=null이면 토큰을 지운다. */
  save(run: HarnessRun, step: HarnessStep, tokenHash: string | null): Promise<void>;
  /** 승인 대기 중이고 해시가 일치할 때만 토큰을 소비하고 next로 옮긴다. 정확히 한 호출만 true를 받는다. */
  claim(runId: string, tokenHash: string, next: HarnessState, at: string): Promise<boolean>;
  load(runId: string): Promise<HarnessRun | null>;
}

export interface HarnessDeps {
  store: HarnessStore;
  retrieve(query: string): Promise<RagSource[]>;
  proposePatch(request: ProposalRequest): Promise<unknown>;
  randomToken(): string;
  hashToken(token: string): Promise<string>;
  newId(): string;
  now(): string;
}

export class HarnessError extends Error {
  constructor(
    readonly code: 'NOT_FOUND' | 'CONFLICT' | 'UNAUTHORIZED',
    message: string,
  ) {
    super(message);
    this.name = 'HarnessError';
  }
}
