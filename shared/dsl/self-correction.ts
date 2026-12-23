import type { ValidationIssue } from './invariants';

export const MAX_SELF_CORRECTIONS = 2;

type Checked<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };
export type CorrectionResult<T> = Checked<T> & { corrections: number };

/** 최초 생성 1회 + 교정 최대 2회. 교정 시 직전 이슈를 생성기에 전달한다. 생성기 예외는 그대로 전파한다. */
export async function withSelfCorrection<T>(
  generate: (feedback: ValidationIssue[]) => Promise<unknown>,
  check: (raw: unknown) => Checked<T>,
): Promise<CorrectionResult<T>> {
  let feedback: ValidationIssue[] = [];
  for (let corrections = 0; ; corrections++) {
    const result = check(await generate(feedback));
    if (result.ok || corrections === MAX_SELF_CORRECTIONS) return { ...result, corrections };
    feedback = result.issues;
  }
}
