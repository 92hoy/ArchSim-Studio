import type { ApiError, ErrorCode } from '@shared/api/contracts';
import type { ValidationIssue } from '@shared/dsl';

export const ERROR_STATUS = {
  INVALID_REQUEST: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNAUTHORIZED: 401,
  RATE_LIMITED: 429,
  LLM_UNAVAILABLE: 503,
  VALIDATION_FAILED: 422,
  INSUFFICIENT_EVIDENCE: 422,
  INTERNAL: 500,
} as const satisfies Record<ErrorCode, number>;

/** 라우트가 던지고 app.onError가 ApiErrorSchema 응답으로 바꾼다. message는 클라이언트에 그대로 노출된다. */
export class ApiFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly issues?: ValidationIssue[],
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

export const errorBody = (code: ErrorCode, message: string, issues?: ValidationIssue[]): ApiError => ({
  error: { code, message, ...(issues ? { issues } : {}) },
});
