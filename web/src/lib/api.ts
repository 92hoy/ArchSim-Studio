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
          title: 'AI 서비스가 잠시 쉬고 있어요 (503)',
          detail: `${err.message} 잠시 후 다시 시도해 주세요. 캔버스 편집과 실시간 시뮬레이션은 지금도 정상 사용할 수 있습니다.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'RATE_LIMITED':
        return {
          title: '무료 AI 호출 한도에 도달했어요 (429)',
          detail: `${err.message} 잠시 기다린 뒤 다시 시도해 주세요. 대기 중인 승인이나 로컬 시뮬레이션은 그대로 유지됩니다.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'INSUFFICIENT_EVIDENCE':
        return {
          title: '검증된 근거가 부족해 안전하게 멈췄어요 (422)',
          detail: `${err.message} 사용자 수와 "읽기가 많다", "주문을 큐로 처리한다" 같은 특징을 함께 적으면 찾기 쉬워집니다. 지금 설계도는 그대로입니다.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'VALIDATION_FAILED':
        return {
          title: '아키텍처 규칙 검사에 통과하지 못했어요 (422)',
          detail: `${err.message} 요구사항을 조금 더 구체적으로 적거나 프리셋을 선택해 시작해 보세요.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'UNAUTHORIZED':
        return {
          title: '승인 토큰이 만료되었거나 유효하지 않아요 (401)',
          detail: `${err.message} 보안을 위해 기존 토큰을 폐기했습니다. AI 자동 개선을 다시 실행해 새 제안을 받아 주세요.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'CONFLICT':
        return {
          title: '이미 처리된 요청이에요 (409)',
          detail: `${err.message} 현재 캔버스 기준으로 다시 분석을 실행해 주세요.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'NOT_FOUND':
        return {
          title: '요청한 실행 기록을 찾을 수 없어요 (404)',
          detail: `${err.message} 새로 분석을 시작해 주세요.`,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
      case 'NETWORK_ERROR':
        return {
          title: 'AI 서버에 연결할 수 없어요',
          detail: '네트워크 또는 백엔드 Worker가 응답하지 않습니다. 캔버스 조작과 로컬 시뮬레이션은 계속 사용할 수 있습니다.',
          status: err.status,
          code: err.code,
          issues: [],
        };
      case 'CONTRACT_MISMATCH':
        return {
          title: 'API 응답 형식이 일치하지 않아요',
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: [],
        };
      default:
        return {
          title: `요청을 처리하지 못했어요 (${err.status || '오류'})`,
          detail: err.message,
          status: err.status,
          code: err.code,
          issues: err.issues,
        };
    }
  }
  return {
    title: '예기치 않은 오류가 발생했어요',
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
