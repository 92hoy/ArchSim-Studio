// @vitest-environment jsdom
import type { EvalResponse, HarnessActionResponse, HarnessRun } from '@shared/api/contracts';
import { applyPatch, KRR_PULSE_URL, PRESETS } from '@shared/dsl';
import { buildDeltaReport, diagnose, simulate } from '@shared/simulator';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

// Polyfill ResizeObserver & DOMMatrixReadOnly for @xyflow/react under jsdom
beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof globalThis.DOMMatrixReadOnly === 'undefined') {
    // @ts-expect-error minimal jsdom shim for React Flow viewport transforms
    globalThis.DOMMatrixReadOnly = class DOMMatrixReadOnly {
      m22 = 1;
      constructor() {}
    };
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {};
  }
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeHarnessRun(overrides: Partial<HarnessRun> = {}): HarnessRun {
  const preset = PRESETS['commerce-500k'];
  const patch = {
    title: '주문 DB 이중화로 SPOF 해소',
    rationale: '주문 DB 레플리카를 1에서 2로 증설하여 단일 장애점을 제거합니다.',
    ops: [{ op: 'update_node' as const, nodeId: 'order-db', changes: { replicas: 2 } }],
  };
  const applied = applyPatch(preset.spec, patch);
  if (!applied.ok) throw new Error('test patch must be valid');
  const delta = buildDeltaReport(simulate(preset.spec, preset.workload), simulate(applied.spec, preset.workload));

  return {
    id: 'run_test_001',
    state: 'AWAITING_APPROVAL',
    attempt: 0,
    spec: preset.spec,
    workload: preset.workload,
    killed: [],
    diagnoses: diagnose(preset.spec, preset.workload),
    sources: [
      {
        id: 'pat-db-ha',
        title: 'Primary-Replica DB 고가용성 패턴',
        score: 0.87,
        snippet: '단일 인스턴스 DB는 SPOF를 유발하므로 최소 2개 레플리카 구성이 필요합니다.',
      },
    ],
    patch,
    delta,
    resultSpec: null,
    failureReason: null,
    steps: [
      { attempt: 0, state: 'DIAGNOSING', detail: 'SPOF 1건(order-db) 감지', createdAt: '2026-12-23T06:00:00.000Z' },
      { attempt: 0, state: 'ANALYZING_RAG', detail: '유사도 0.87 패턴 1건 검색됨', createdAt: '2026-12-23T06:00:01.000Z' },
      { attempt: 0, state: 'AWAITING_APPROVAL', detail: '사용자 HITL 승인 대기 중', createdAt: '2026-12-23T06:00:02.000Z' },
    ],
    createdAt: '2026-12-23T06:00:00.000Z',
    updatedAt: '2026-12-23T06:00:02.000Z',
    ...overrides,
  };
}

describe('ArchSim Studio UI', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('updates KPI HUD immediately when a node is killed and recovered', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Initial commerce-500k has sync alive and 1 SPOF (order-db)
    expect(screen.getByTestId('kpi-availability').textContent).toContain('동기 경로 정상');
    expect(screen.getByTestId('kpi-spof').textContent).toContain('1개');

    // Select order-db from inspector list and click Kill
    await user.click(within(screen.getByTestId('inspector-empty')).getByRole('button', { name: /주문 DB/ }));
    await user.click(screen.getByTestId('inspector-kill-btn'));

    // Killing order-db breaks sync path -> 0.000% availability & 10,000 ms p95
    expect(screen.getByTestId('kpi-availability').textContent).toContain('0.000%');
    expect(screen.getByTestId('kpi-availability').textContent).toContain('동기 경로 단절');
    expect(screen.getByTestId('kpi-p95').textContent).toContain('10,000 ms');
    expect(screen.getByTestId('inspector-panel').textContent).toContain('중단됨 (Kill)');

    // Recover restores sync path
    await user.click(screen.getByTestId('inspector-kill-btn'));
    expect(screen.getByTestId('kpi-availability').textContent).toContain('동기 경로 정상');
  });

  it('edits node tier/replicas via applyPatch in Inspector and shows issues on invalid values', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Select order-db (initially medium x 1, SPOF = 1)
    await user.click(within(screen.getByTestId('inspector-empty')).getByRole('button', { name: /주문 DB/ }));
    expect(screen.getByTestId('kpi-spof').textContent).toContain('1개');

    // Increase replicas to 2 -> resolves SPOF
    await user.click(screen.getByRole('button', { name: '레플리카 증가' }));
    expect(screen.getByTestId('kpi-spof').textContent).toContain('0개');

    // Change tier to large
    const costBefore = screen.getByTestId('kpi-cost').textContent;
    await user.selectOptions(screen.getByTestId('inspector-tier-select'), 'large');
    expect(screen.getByTestId('kpi-cost').textContent).not.toBe(costBefore);

    // Invalid replica input (25 > 20) triggers validation issue display
    const replicaInput = screen.getByTestId('inspector-replicas-input');
    fireEvent.change(replicaInput, { target: { value: '25' } });
    expect(screen.getByTestId('inspector-patch-error')).toBeTruthy();
    expect(screen.getByTestId('inspector-patch-error').textContent).toContain('패치 검증 실패');
  });

  it('renders KRR Pulse drilldown link with target="_blank" and rel="noopener noreferrer" for mq nodes', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Select order-mq in commerce-500k
    await user.click(screen.getByRole('button', { name: /주문 이벤트/ }));
    const link = screen.getByTestId('krr-pulse-link');
    expect(link.getAttribute('href')).toBe(KRR_PULSE_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('sends exact HITL reject payload, never exposes approvalToken, and shows FAILED_SAFE original preserved notice', async () => {
    const user = userEvent.setup();
    const secretToken = 'tok_secret_never_render_1234567890';
    const initialRun = makeHarnessRun();
    const rejectedRun = makeHarnessRun({
      state: 'FAILED_SAFE',
      failureReason: '사용자가 패치 적용을 거절했습니다.',
      steps: [
        ...initialRun.steps,
        { attempt: 0, state: 'FAILED_SAFE', detail: '사용자 거절로 중단', createdAt: '2026-12-23T06:00:05.000Z' },
      ],
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/harness/start') {
        const res: HarnessActionResponse = { run: initialRun, approvalToken: secretToken };
        return jsonResponse(res);
      }
      if (url === '/api/harness/approve') {
        const res: HarnessActionResponse = { run: rejectedRun, approvalToken: null };
        return jsonResponse(res);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
    });

    render(<App />);
    await user.click(screen.getByTestId('tab-harness'));
    await user.click(screen.getByTestId('harness-start-btn'));

    // HITL card & timeline appear
    const card = await screen.findByTestId('hitl-approval-card');
    expect(card.textContent).toContain('주문 DB 이중화로 SPOF 해소');
    expect(card.textContent).toContain('유사도 87.0%');
    expect(screen.getByTestId('harness-timeline').textContent).toContain('SPOF 1건');

    // Secret approvalToken must NEVER appear in DOM or Web Storage
    expect(document.body.innerHTML).not.toContain(secretToken);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Click Reject
    await user.click(screen.getByTestId('hitl-reject-btn'));

    const failedBanner = await screen.findByTestId('harness-failed-safe');
    expect(failedBanner.textContent).toContain('사용자가 패치 적용을 거절했습니다.');
    expect(failedBanner.textContent).toContain('원본 아키텍처가 변경 없이 안전하게 유지되었습니다.');

    // Verify exact approve/reject request body
    const approveCall = fetchMock.mock.calls.find(([u]) => u === '/api/harness/approve');
    expect(approveCall).toBeDefined();
    const sentBody = JSON.parse(String(approveCall![1]?.body));
    expect(sentBody).toEqual({
      runId: 'run_test_001',
      approvalToken: secretToken,
      decision: 'reject',
    });
  });

  it('handles retry with a new approvalToken card and applies resultSpec on VERIFIED', async () => {
    const user = userEvent.setup();
    const token0 = 'tok_attempt_0_secret';
    const token1 = 'tok_attempt_1_secret';

    const preset = PRESETS['commerce-500k'];
    const verifiedApplied = applyPatch(preset.spec, {
      title: '재시도 패치: 주문 DB 이중화',
      rationale: '회귀 없이 SPOF 해소',
      ops: [{ op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } }],
    });
    if (!verifiedApplied.ok) throw new Error('valid patch expected');

    const runAttempt0 = makeHarnessRun({ attempt: 0 });
    const runAttempt1 = makeHarnessRun({
      attempt: 1,
      patch: {
        title: '재시도 패치: 주문 DB 이중화',
        rationale: '회귀를 회피해 DB 레플리카만 2로 증설합니다.',
        ops: [{ op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } }],
      },
      steps: [
        ...runAttempt0.steps,
        { attempt: 0, state: 'ROLLING_BACK', detail: 'p95 회귀 감지로 롤백', createdAt: '2026-12-23T06:00:05.000Z' },
        { attempt: 1, state: 'RETRYING', detail: '대안 패치 재시도', createdAt: '2026-12-23T06:00:06.000Z' },
        { attempt: 1, state: 'AWAITING_APPROVAL', detail: '새 승인 토큰 발급', createdAt: '2026-12-23T06:00:07.000Z' },
      ],
    });
    const runVerified = makeHarnessRun({
      attempt: 1,
      state: 'VERIFIED',
      resultSpec: verifiedApplied.spec,
      steps: [
        ...runAttempt1.steps,
        { attempt: 1, state: 'VERIFIED', detail: '회귀 가드 통과', createdAt: '2026-12-23T06:00:09.000Z' },
      ],
    });

    let approveCallCount = 0;
    const approvePayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/harness/start') {
        return jsonResponse({ run: runAttempt0, approvalToken: token0 });
      }
      if (url === '/api/harness/approve') {
        approvePayloads.push(JSON.parse(String(init?.body)));
        approveCallCount += 1;
        if (approveCallCount === 1) {
          return jsonResponse({ run: runAttempt1, approvalToken: token1 });
        }
        return jsonResponse({ run: runVerified, approvalToken: null });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
    });

    render(<App />);
    expect(screen.getByTestId('kpi-spof').textContent).toContain('1개');

    await user.click(screen.getByTestId('tab-harness'));
    await user.click(screen.getByTestId('harness-start-btn'));
    await screen.findByTestId('hitl-approval-card');

    // Approve attempt 0 -> server rolls back and returns attempt 1 with new token
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hitl-approval-card').textContent).toContain('시도 #1');
      expect(screen.getByTestId('hitl-approval-card').textContent).toContain('재시도 패치: 주문 DB 이중화');
    });
    expect(document.body.innerHTML).not.toContain(token0);
    expect(document.body.innerHTML).not.toContain(token1);

    // Approve attempt 1 -> VERIFIED -> resultSpec applied to canvas (SPOF drops from 1 to 0)
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await screen.findByTestId('harness-verified');
    expect(screen.getByTestId('kpi-spof').textContent).toContain('0개');

    expect(approvePayloads).toEqual([
      { runId: 'run_test_001', approvalToken: token0, decision: 'approve' },
      { runId: 'run_test_001', approvalToken: token1, decision: 'approve' },
    ]);
  });

  it('distinguishes 503, 429, and 422 API errors in natural language generation without breaking local simulation', async () => {
    const user = userEvent.setup();
    const responses = [
      jsonResponse({ error: { code: 'LLM_UNAVAILABLE', message: 'Gemini API 키가 설정되지 않았습니다.' } }, 503),
      jsonResponse({ error: { code: 'RATE_LIMITED', message: '분당 무료 호출 한도에 도달했습니다.' } }, 429),
      jsonResponse(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: '불변식 검증에 실패했습니다.',
            issues: [{ code: 'NO_CLIENT_ENTRY', message: 'client 노드 누락', refs: [] }],
          },
        },
        422,
      ),
    ];
    let idx = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => responses[idx++]!);

    render(<App />);
    const textarea = screen.getByLabelText('아키텍처 설명 프롬프트');
    await user.type(textarea, '고트래픽 실시간 결제 파이프라인 설계');

    // 503 error
    await user.click(screen.getByTestId('generate-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('generate-error').textContent).toContain('503');
    });

    // 429 error
    await user.click(screen.getByTestId('generate-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('generate-error').textContent).toContain('429');
    });

    // 422 error with validation issues
    await user.click(screen.getByTestId('generate-submit'));
    await waitFor(() => {
      const box = screen.getByTestId('generate-error');
      expect(box.textContent).toContain('422');
      expect(box.textContent).toContain('NO_CLIENT_ENTRY');
    });

    // Local preset switching & simulation still work seamlessly
    await user.click(screen.getByTestId('preset-url-shortener'));
    expect(screen.getByTestId('kpi-async').textContent).toContain('큐 없음');
  });

  it('renders Eval empty state when latest=null and explicit disclaimer when mode=offline-mock', async () => {
    const user = userEvent.setup();
    const emptyPayload: EvalResponse = { latest: null, history: [] };
    const mockReport: EvalResponse = {
      latest: {
        id: 'eval_mock_1',
        createdAt: '2026-12-23T06:00:00.000Z',
        mode: 'offline-mock',
        total: 28,
        metrics: {
          schemaValidity: 0.964,
          diagnosisAccuracy: 0.929,
          hallucinationRate: 0.0,
          guardrailPassRate: 1.0,
        },
        judgeScore: null,
        passed: true,
        failures: [],
      },
      history: [],
    };

    let callNum = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      callNum += 1;
      return jsonResponse(callNum === 1 ? emptyPayload : mockReport);
    });

    render(<App />);
    await user.click(screen.getByTestId('tab-eval'));

    // Empty state + trust principles
    const empty = await screen.findByTestId('eval-empty');
    expect(empty.textContent).toContain('아직 기록된 Eval 결과가 없습니다');
    const panel = screen.getByTestId('eval-trust-panel');
    expect(panel.textContent).toContain('Fail-Closed');
    expect(panel.textContent).toContain('HITL');
    expect(panel.textContent).toContain('수치 환각');

    // Refresh loads offline-mock report -> explicit disclaimer shown + 4 gates rendered
    await user.click(screen.getByRole('button', { name: 'Eval 리포트 새로고침' }));
    const notice = await screen.findByTestId('eval-offline-mock-notice');
    expect(notice.textContent).toContain('실제 LLM 품질 측정이 아님');
    expect(within(panel).getByTestId('eval-metric-schemaValidity').textContent).toContain('96.4%');
    expect(within(panel).getByTestId('eval-metric-hallucinationRate').textContent).toContain('0.0%');
  });

  it('shows current origin + /mcp in Remote MCP modal', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('open-mcp-modal'));
    const modal = screen.getByTestId('mcp-modal');
    expect(within(modal).getByTestId('mcp-endpoint').textContent).toBe(`${window.location.origin}/mcp`);
    expect(modal.textContent).toContain('claude mcp add --transport http archsim-studio');
    expect(modal.textContent).toContain('mcpServers');
  });
});
