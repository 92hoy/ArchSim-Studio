import {
  type ApiError,
  ApiErrorSchema,
  type ErrorCode,
  type EvalResponse,
  EvalResponseSchema,
  type GenerateResponse,
  GenerateResponseSchema,
  type HarnessActionResponse,
  HarnessActionResponseSchema,
  type HarnessApproveRequestSchema,
  type Snapshot,
  SnapshotListResponseSchema,
  SnapshotSchema,
} from '@shared/api/contracts';
import type { ArchSpec, ValidationIssue, Workload } from '@shared/dsl';
import type { z } from 'zod';

export type SnapshotSummary = z.infer<typeof SnapshotListResponseSchema>['snapshots'][number];

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR' | 'CONTRACT_MISMATCH';
  readonly issues: ValidationIssue[];

  constructor(
    message: string,
    status: number,
    code: ErrorCode | 'NETWORK_ERROR' | 'CONTRACT_MISMATCH',
    issues: ValidationIssue[] = [],
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export function describeApiError(err: unknown): {
  title: string;
  detail: string;
  status?: number;
  code?: string;
  issues: ValidationIssue[];
} {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case 'LLM_UNAVAILABLE':
        return {
          title: 'AI 백엔드 일시 불가 (503)',
          detail: `${err.message} 로컬 캔버스와 시뮬레이션은 계속 사용할 수 있습니다.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'RATE_LIMITED':
        return {
          title: '무료 호출 한도 초과 (429)',
          detail: `${err.message} 잠시 후 다시 시도하거나 로컬 편집·시뮬레이션을 이용하세요.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'INSUFFICIENT_EVIDENCE':
        return {
          title: '근거 부족으로 안전 중단 (422 · Fail-Closed)',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'VALIDATION_FAILED':
        return {
          title: '아키텍처 검증 실패 (422)',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'UNAUTHORIZED':
        return {
          title: '인증 또는 승인 토큰 오류 (401)',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'CONFLICT':
        return {
          title: '상태 충돌 (409)',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'NOT_FOUND':
        return {
          title: '대상을 찾을 수 없음 (404)',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'NETWORK_ERROR':
        return {
          title: 'API 서버에 연결할 수 없음',
          detail: '백엔드 Worker가 실행 중이 아니거나 오프라인 상태입니다. 캔버스와 로컬 시뮬레이션은 정상 동작합니다.',
          status: err.status,
          code: err.code,
          issues: [],
        };
      case 'CONTRACT_MISMATCH':
        return {
          title: 'API 응답 계약 불일치',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: [],
        };
      default:
        return {
          title: `요청 실패 (${err.status || '오류'})`,
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
    }
  }
  return {
    title: '예기치 않은 오류',
    detail: err instanceof Error ? err.message : String(err),
    issues: [],
  };
}

function defaultMessageForStatus(status: number): { code: ErrorCode; message: string } {
  if (status === 503) return { code: 'LLM_UNAVAILABLE', message: 'AI 서비스가 일시적으로 응답하지 않습니다.' };
  if (status === 429) return { code: 'RATE_LIMITED', message: 'API 요청 한도를 초과했습니다.' };
  if (status === 422) return { code: 'VALIDATION_FAILED', message: '요청 데이터가 검증 규칙을 통과하지 못했습니다.' };
  if (status === 401) return { code: 'UNAUTHORIZED', message: '승인 토큰이 만료되었거나 유효하지 않습니다.' };
  if (status === 404) return { code: 'NOT_FOUND', message: '요청한 API 경로 또는 리소스를 찾을 수 없습니다.' };
  if (status === 409) return { code: 'CONFLICT', message: '이미 처리되었거나 상태가 충돌했습니다.' };
  if (status === 400) return { code: 'INVALID_REQUEST', message: '잘못된 요청 형식입니다.' };
  return { code: 'INTERNAL', message: `서버 오류가 발생했습니다 (HTTP ${status}).` };
}

async function requestJson<T>(url: string, init: RequestInit | undefined, schema: z.ZodType<T>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError('네트워크 연결에 실패했습니다.', 0, 'NETWORK_ERROR');
  }

  let rawBody: unknown = null;
  const text = await response.text();
  if (text.trim().length > 0) {
    try {
      rawBody = JSON.parse(text);
    } catch {
      rawBody = null;
    }
  }

  if (!response.ok) {
    const parsedErr = ApiErrorSchema.safeParse(rawBody);
    if (parsedErr.success) {
      const apiErr: ApiError['error'] = parsedErr.data.error;
      throw new ApiClientError(apiErr.message, response.status, apiErr.code, apiErr.issues ?? []);
    }
    const fallback = defaultMessageForStatus(response.status);
    throw new ApiClientError(fallback.message, response.status, fallback.code);
  }

  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new ApiClientError(`계약 스키마 검증 실패: ${detail}`, response.status, 'CONTRACT_MISMATCH');
  }
  return parsed.data;
}

export function apiGenerateArchitecture(prompt: string): Promise<GenerateResponse> {
  return requestJson('/api/generate', { method: 'POST', body: JSON.stringify({ prompt }) }, GenerateResponseSchema);
}

export function apiStartHarness(spec: ArchSpec, workload: Workload, killed: string[]): Promise<HarnessActionResponse> {
  return requestJson(
    '/api/harness/start',
    { method: 'POST', body: JSON.stringify({ spec, workload, killed }) },
    HarnessActionResponseSchema,
  );
}

export function apiApproveHarness(
  payload: z.infer<typeof HarnessApproveRequestSchema>,
): Promise<HarnessActionResponse> {
  return requestJson('/api/harness/approve', { method: 'POST', body: JSON.stringify(payload) }, HarnessActionResponseSchema);
}

export function apiListSnapshots(): Promise<{ snapshots: SnapshotSummary[] }> {
  return requestJson('/api/snapshots', { method: 'GET' }, SnapshotListResponseSchema);
}

export function apiSaveSnapshot(name: string, spec: ArchSpec, workload: Workload): Promise<Snapshot> {
  return requestJson('/api/snapshots', { method: 'POST', body: JSON.stringify({ name, spec, workload }) }, SnapshotSchema);
}

export function apiLoadSnapshot(id: string): Promise<Snapshot> {
  return requestJson(`/api/snapshots/${encodeURIComponent(id)}`, { method: 'GET' }, SnapshotSchema);
}

export function apiGetEval(): Promise<EvalResponse> {
  return requestJson('/api/eval', { method: 'GET' }, EvalResponseSchema);
}
