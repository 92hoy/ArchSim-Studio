// @vitest-environment jsdom
import type { EvalResponse, HarnessActionResponse, HarnessRun } from '@shared/api/contracts';
import { applyPatch, KRR_PULSE_URL, PRESETS } from '@shared/dsl';
import { answerExperiment, buildDeltaReport, buildExperiments, diagnose, HIGH_LATENCY_P95_MS, simulate } from '@shared/simulator';
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { GUIDE_BANNER_STORAGE_KEY } from '../components/GuideBanner';
import { KpiHud } from '../components/KpiHud';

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

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: width,
  });
  window.dispatchEvent(new Event('resize'));
}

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

describe('ArchSim Studio UI (UX Overhaul)', () => {
  beforeEach(() => {
    setViewportWidth(1440);
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps the right panel open on desktop, shows dismissible guide banner persisted safely to localStorage', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    // The panel is always open; before a selection it explains what selecting a part does
    expect(screen.getByTestId('workspace-drawer').getAttribute('data-drawer-mode')).toBe('docked');
    expect(screen.getByTestId('inspector-empty').textContent).toContain('부품을 누르면 여기서 끄거나 크기와 대수를 바꾸고');
    expect(screen.queryByTestId('inspector-panel')).toBeNull();

    // Guide banner visible on first entry and persisted on dismiss
    const banner = screen.getByTestId('guide-banner');
    expect(banner.textContent).toContain('질문을 하나 눌러');
    expect(banner.textContent).toContain('작동 원리');

    await user.click(screen.getByTestId('guide-banner-close'));
    expect(screen.queryByTestId('guide-banner')).toBeNull();
    expect(localStorage.getItem(GUIDE_BANNER_STORAGE_KEY)).toBe('1');
    unmount();

    // Re-mount remembers dismissed state
    render(<App />);
    expect(screen.queryByTestId('guide-banner')).toBeNull();
  });

  it('handles localStorage access failure safely without crashing', async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });

    render(<App />);
    expect(screen.getByTestId('guide-banner')).toBeTruthy();
    await user.click(screen.getByTestId('guide-banner-close'));
    expect(screen.queryByTestId('guide-banner')).toBeNull();
  });

  it('updates KPI HUD immediately when a node is killed and recovered via Inspector and Reset button', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Initial commerce-500k has sync alive and 1 SPOF (order-db)
    expect(screen.getByTestId('kpi-availability').getAttribute('data-tone')).toBe('plain');
    expect(screen.getByTestId('kpi-spof').textContent).toContain('1개');

    // Click SPOF KPI chip to open Inspector on order-db
    await user.click(screen.getByTestId('kpi-spof'));
    expect(screen.getByTestId('workspace-drawer')).toBeTruthy();
    await user.click(screen.getByTestId('inspector-kill-btn'));

    // Killing order-db breaks sync path -> 0.000% availability & 10,000 ms p95
    expect(screen.getByTestId('kpi-availability').textContent).toContain('0.000%');
    expect(screen.getByTestId('kpi-availability').getAttribute('data-tone')).toBe('bad');
    expect(screen.getByTestId('kpi-p95').textContent).toContain('10,000 ms');
    expect(screen.getByTestId('inspector-panel').textContent).toContain('중단됨 (Kill)');

    // Always-visible bottom-right [장애 초기화] button restores sync path
    const resetBtn = screen.getByTestId('canvas-reset-killed') as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(false);
    await user.click(resetBtn);
    expect(screen.getByTestId('kpi-availability').getAttribute('data-tone')).toBe('plain');
    expect(resetBtn.disabled).toBe(true);
  });

  it('keeps Advanced Settings collapsed by default and edits node tier/replicas via applyPatch with issue display', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Open order-db in Inspector via SPOF chip
    await user.click(screen.getByTestId('kpi-spof'));
    expect(screen.getByTestId('kpi-spof').textContent).toContain('1개');

    // Advanced Settings accordion starts collapsed
    const advToggle = screen.getByTestId('inspector-advanced-toggle');
    expect(advToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('inspector-advanced-content')).toBeNull();
    // Size controls are used often, so they stay outside the accordion
    expect(screen.getByTestId('inspector-tier-select')).toBeTruthy();

    // Expand Advanced Settings
    await user.click(advToggle);
    expect(advToggle.getAttribute('aria-expanded')).toBe('true');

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

  it('shows KRR Pulse deep broker simulator link OUTSIDE accordion across desktop, tablet, and mobile viewports', async () => {

    for (const width of [1440, 820, 390]) {
      setViewportWidth(width);
      const { unmount } = render(<App />);

      // Click mq node (order-mq) directly on canvas
      fireEvent.click(screen.getByTestId('arch-node-order-mq'));

      // Check appropriate container mode per breakpoint
      if (width >= 1024) {
        expect(screen.getByTestId('workspace-drawer').getAttribute('data-drawer-mode')).toBe('docked');
      } else if (width >= 768) {
        expect(screen.getByTestId('workspace-drawer').getAttribute('data-drawer-mode')).toBe('slide-over');
      } else {
        expect(screen.getByTestId('workspace-bottom-sheet').getAttribute('data-drawer-mode')).toBe('bottom-sheet');
      }

      // Accordion is still closed, yet KRR Pulse card is prominently visible outside it!
      expect(screen.getByTestId('inspector-advanced-toggle').getAttribute('aria-expanded')).toBe('false');
      const link = screen.getByTestId('krr-pulse-link');
      expect(link.getAttribute('href')).toBe(KRR_PULSE_URL);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link.textContent).toContain('KRR Pulse 심화 브로커 시뮬레이터');

      // Esc closes drawer/sheet cleanly
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('inspector-panel')).toBeNull();
      expect(screen.queryByTestId('workspace-bottom-sheet')).toBeNull();
      // On desktop the panel stays and shows the guidance again
      if (width >= 1024) expect(screen.getByTestId('inspector-empty')).toBeTruthy();
      else expect(screen.queryByTestId('workspace-drawer')).toBeNull();

      unmount();
    }
  });

  it('starts harness immediately on AI CTA, sends exact HITL reject payload, never exposes approvalToken, and preserves FAILED_SAFE stepper integrity', async () => {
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
    const cta = screen.getByTestId('ai-improve-cta');
    expect(cta.getAttribute('data-emphasized')).toBe('true');
    await user.click(cta);

    // HITL card, 4-stage stepper & timeline appear immediately
    const card = await screen.findByTestId('hitl-approval-card');
    expect(card.textContent).toContain('주문 DB 이중화로 SPOF 해소');
    expect(card.textContent).toContain('유사도 87.0%');
    expect(screen.getByTestId('stepper-step-diagnose').getAttribute('data-status')).toBe('done');
    expect(screen.getByTestId('stepper-step-rag').getAttribute('data-status')).toBe('done');
    expect(screen.getByTestId('stepper-step-approval').getAttribute('data-status')).toBe('active');
    expect(screen.getByTestId('stepper-step-verified').getAttribute('data-status')).toBe('pending');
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
    expect(screen.getByTestId('stepper-step-approval').getAttribute('data-status')).toBe('failed');
    expect(screen.getByTestId('stepper-step-verified').getAttribute('data-status')).toBe('pending');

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

  it('handles retry with a new approvalToken card, rollback notice, and applies resultSpec on VERIFIED', async () => {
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

    await user.click(screen.getByTestId('ai-improve-cta'));
    await screen.findByTestId('hitl-approval-card');

    // Approve attempt 0 -> server rolls back and returns attempt 1 with new token
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hitl-approval-card').textContent).toContain('시도 #1');
      expect(screen.getByTestId('hitl-approval-card').textContent).toContain('재시도 패치: 주문 DB 이중화');
      expect(screen.getByTestId('harness-retry-notice').textContent).toContain('자동 롤백');
    });
    expect(document.body.innerHTML).not.toContain(token0);
    expect(document.body.innerHTML).not.toContain(token1);

    // Approve attempt 1 -> VERIFIED -> resultSpec applied to canvas (SPOF drops from 1 to 0)
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await screen.findByTestId('harness-verified');
    expect(screen.getByTestId('stepper-step-verified').getAttribute('data-status')).toBe('done');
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
    const input = screen.getByLabelText('만들 서비스 설명');
    await user.type(input, '고트래픽 실시간 결제 파이프라인 설계');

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
    await user.click(screen.getByTestId('design-menu-trigger'));
    await user.click(screen.getByTestId('preset-url-shortener'));
    expect(screen.getByTestId('kpi-spof').textContent).toContain('0개');
  });

  it('opens Eval modal with factual empty state when latest=null and explicit offline-mock disclaimer', async () => {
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
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).startsWith('https://api.github.com/')) return jsonResponse({}, 403);
      callNum += 1;
      return jsonResponse(callNum === 1 ? emptyPayload : mockReport);
    });

    render(<App />);
    await user.click(screen.getByTestId('ai-menu-trigger'));
    await user.click(screen.getByTestId('open-eval-modal'));

    // Empty state + trust principles (F-11: factual empty state only)
    const empty = await screen.findByTestId('eval-empty');
    expect(empty.textContent).toContain('서버에 올라온 상세 점수가 아직 없습니다');
    expect(empty.textContent).not.toContain('GitHub Actions');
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

    // Esc closes Eval modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('eval-modal')).toBeNull();
  });

  it('shows current origin + /mcp in Remote MCP modal and keeps Snapshot modal accessible', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ snapshots: [] }));

    render(<App />);
    await user.click(screen.getByTestId('link-menu-trigger'));
    await user.click(screen.getByTestId('open-mcp-modal'));
    const modal = screen.getByTestId('mcp-modal');
    expect(within(modal).getByTestId('mcp-endpoint').textContent).toBe(`${window.location.origin}/mcp`);
    expect(modal.textContent).toContain('claude mcp add --transport http archsim-studio');
    expect(modal.textContent).toContain('mcpServers');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('mcp-modal')).toBeNull();

    // Snapshot save/load modal remains accessible
    await user.click(screen.getByTestId('save-menu-trigger'));
    await user.click(screen.getByTestId('open-snapshot-modal'));
    expect(screen.getByTestId('snapshot-modal')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('snapshot-modal')).toBeNull();
  });

  it('F-04: disables Approve with stale warning when spec/workload/killed changes, while allowing Reject and Re-run', async () => {
    const user = userEvent.setup();
    const token = 'tok_stale_check_001';
    const initialRun = makeHarnessRun();
    const rejectedRun = makeHarnessRun({
      state: 'FAILED_SAFE',
      failureReason: '사용자가 패치 적용을 거절했습니다.',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/harness/start') return jsonResponse({ run: initialRun, approvalToken: token });
      if (url === '/api/harness/approve') return jsonResponse({ run: rejectedRun, approvalToken: null });
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
    });

    render(<App />);
    await user.click(screen.getByTestId('ai-improve-cta'));
    await screen.findByTestId('hitl-approval-card');

    expect((screen.getByTestId('hitl-approve-btn') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('hitl-stale-warning')).toBeNull();

    // Mutate traffic DAU slider after harness started
    fireEvent.change(screen.getByTestId('slider-dau'), { target: { value: '6.5' } });

    const staleWarning = await screen.findByTestId('hitl-stale-warning');
    expect(staleWarning.textContent).toContain('현재 캔버스와 기준 스펙이 다릅니다');
    expect((screen.getByTestId('hitl-approve-btn') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('hitl-reject-btn') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('harness-start-btn') as HTMLButtonElement).disabled).toBe(false);

    // Reject still works while stale
    await user.click(screen.getByTestId('hitl-reject-btn'));
    await screen.findByTestId('harness-failed-safe');
  });

  it('F-04: prevents in-flight VERIFIED response from overwriting a newer canvas edited mid-request', async () => {
    const user = userEvent.setup();
    const token = 'tok_inflight_race_001';
    const preset = PRESETS['commerce-500k'];
    const applied = applyPatch(preset.spec, {
      title: '주문 DB 이중화',
      rationale: 'SPOF 제거',
      ops: [{ op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } }],
    });
    if (!applied.ok) throw new Error('expected valid patch');

    const initialRun = makeHarnessRun();
    const verifiedRun = makeHarnessRun({
      state: 'VERIFIED',
      resultSpec: applied.spec,
    });

    let resolveApprove!: (res: Response) => void;
    const approvePromise = new Promise<Response>((resolve) => {
      resolveApprove = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/harness/start') return jsonResponse({ run: initialRun, approvalToken: token });
      if (url === '/api/harness/approve') return approvePromise;
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
    });

    render(<App />);
    await user.click(screen.getByTestId('ai-improve-cta'));
    await screen.findByTestId('hitl-approval-card');

    // Start approve request (stays in-flight)
    await user.click(screen.getByTestId('hitl-approve-btn'));

    // While approve is in-flight, user switches canvas to url-shortener (5 nodes, has url-db, no order-db)
    await user.click(screen.getByTestId('design-menu-trigger'));
    await user.click(screen.getByTestId('preset-url-shortener'));
    expect(screen.getByTestId('arch-node-url-db')).toBeTruthy();

    // Now resolve the stale approve request with VERIFIED commerce-500k spec
    resolveApprove(jsonResponse({ run: verifiedRun, approvalToken: null }));

    // Newer canvas (url-shortener) must NOT be overwritten, and stale VERIFIED notice appears
    const staleVerified = await screen.findByTestId('harness-verified-stale');
    expect(staleVerified.textContent).toContain('현재 캔버스와 기준 스펙이 다릅니다');
    expect(screen.getByTestId('arch-node-url-db')).toBeTruthy();
    expect(screen.queryByTestId('arch-node-order-db')).toBeNull();
  });

  it('F-10(d): keeps in-memory approvalToken for retry on network error and 429, and discards it on 401/409', async () => {
    const user = userEvent.setup();
    const token = 'tok_retry_preserve_001';
    const preset = PRESETS['commerce-500k'];
    const applied = applyPatch(preset.spec, {
      title: '주문 DB 이중화',
      rationale: 'SPOF 제거',
      ops: [{ op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } }],
    });
    if (!applied.ok) throw new Error('expected valid patch');

    const initialRun = makeHarnessRun();
    const verifiedRun = makeHarnessRun({ state: 'VERIFIED', resultSpec: applied.spec });

    let approveAttempts = 0;
    const sentTokens: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/harness/start') return jsonResponse({ run: initialRun, approvalToken: token });
      if (url === '/api/harness/approve') {
        const body = JSON.parse(String(init?.body)) as { approvalToken: string };
        sentTokens.push(body.approvalToken);
        approveAttempts += 1;
        if (approveAttempts === 1) throw new TypeError('Failed to fetch');
        if (approveAttempts === 2) {
          return jsonResponse({ error: { code: 'RATE_LIMITED', message: '잠시 후 다시 시도하세요.' } }, 429);
        }
        return jsonResponse({ run: verifiedRun, approvalToken: null });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
    });

    render(<App />);
    await user.click(screen.getByTestId('ai-improve-cta'));
    await screen.findByTestId('hitl-approval-card');

    // 1st click: network error -> token preserved, Approve button stays enabled
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await screen.findByTestId('harness-error');
    expect((screen.getByTestId('hitl-approve-btn') as HTMLButtonElement).disabled).toBe(false);

    // 2nd click: 429 RATE_LIMITED -> token still preserved, Approve button stays enabled
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('harness-error').textContent).toContain('429');
    });
    expect((screen.getByTestId('hitl-approve-btn') as HTMLButtonElement).disabled).toBe(false);

    // 3rd click: succeeds with the exact same in-memory token
    await user.click(screen.getByTestId('hitl-approve-btn'));
    await screen.findByTestId('harness-verified');
    expect(sentTokens).toEqual([token, token, token]);
    expect(document.body.innerHTML).not.toContain(token);
  });

  it('F-10(d): discards approvalToken on 401 UNAUTHORIZED and 409 CONFLICT', async () => {
    const user = userEvent.setup();
    const initialRun = makeHarnessRun();

    for (const errCase of [
      { status: 401, code: 'UNAUTHORIZED', message: '유효하지 않은 토큰입니다.' },
      { status: 409, code: 'CONFLICT', message: '이미 소비된 토큰입니다.' },
    ]) {
      vi.restoreAllMocks();
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/harness/start') return jsonResponse({ run: initialRun, approvalToken: `tok_${errCase.status}` });
        if (url === '/api/harness/approve') {
          return jsonResponse({ error: { code: errCase.code, message: errCase.message } }, errCase.status);
        }
        return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
      });

      const { unmount } = render(<App />);
      await user.click(screen.getByTestId('ai-improve-cta'));
      await screen.findByTestId('hitl-approval-card');

      await user.click(screen.getByTestId('hitl-approve-btn'));
      await waitFor(() => {
        expect(screen.getByTestId('harness-error').textContent).toContain(String(errCase.status));
      });
      expect((screen.getByTestId('hitl-approve-btn') as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTestId('hitl-reject-btn') as HTMLButtonElement).disabled).toBe(true);
      unmount();
    }
  });

  it('F-11: uses shared HIGH_LATENCY_P95_MS threshold in KpiHud', () => {
    const preset = PRESETS['commerce-500k'];
    const base = simulate(preset.spec, preset.workload);

    const { rerender } = render(
      <KpiHud spec={preset.spec} simResult={{ ...base, p95Ms: HIGH_LATENCY_P95_MS - 1 }} onSelectNode={() => {}} onOpenMetric={() => {}} />,
    );
    expect(screen.getByTestId('kpi-p95').getAttribute('data-tone')).toBe('plain');

    rerender(
      <KpiHud spec={preset.spec} simResult={{ ...base, p95Ms: HIGH_LATENCY_P95_MS }} onSelectNode={() => {}} onOpenMetric={() => {}} />,
    );
    expect(screen.getByTestId('kpi-p95').getAttribute('data-tone')).toBe('warn');
  });

  it('answers a what-if question from the simulator and restores the previous state', async () => {
    const user = userEvent.setup();
    render(<App />);
    const availability = screen.getByTestId('kpi-availability').textContent;
    const preset = PRESETS['commerce-500k'];

    await user.click(screen.getByTestId('experiment-db-down'));
    const answer = screen.getByTestId('experiment-answer');
    expect(answer.getAttribute('data-verdict')).toBe('down');
    expect(screen.getByTestId('arch-node-order-db').getAttribute('data-killed')).toBe('true');
    expect(simulate(preset.spec, preset.workload, { killed: ['order-db'] }).syncAlive).toBe(false);

    await user.click(screen.getByTestId('experiment-restore'));
    expect(screen.queryByTestId('experiment-answer')).toBeNull();
    expect(screen.getByTestId('kpi-availability').textContent).toBe(availability);
  });

  it('keeps the KRR Pulse link visible in the header and on the MQ node without any click', () => {
    render(<App />);
    for (const id of ['krr-pulse-header', 'krr-pulse-node-order-mq']) {
      const link = screen.getByTestId(id);
      expect(link.getAttribute('href')).toBe(KRR_PULSE_URL);
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('adds a node through the sheet and undoes it', async () => {
    const user = userEvent.setup();
    render(<App />);
    const count = () => document.querySelectorAll('[data-testid^="arch-node-"][data-node-type]').length;
    const before = count();
    expect((screen.getByTestId('canvas-undo') as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByTestId('canvas-add-node'));
    await user.click(screen.getByTestId('add-type-cache'));
    await user.click(screen.getByTestId('add-node-submit'));
    expect(screen.queryByTestId('add-node-sheet')).toBeNull();
    expect(count()).toBe(before + 1);
    await user.click(screen.getByTestId('canvas-undo'));
    expect(count()).toBe(before);
  });

  it('calls the MCP endpoint with the current design from the MCP sheet', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      jsonResponse({ jsonrpc: '2.0', id: 1, result: { structuredContent: { p95Ms: 42 } } }),
    );
    render(<App />);
    await user.click(screen.getByTestId('link-menu-trigger'));
    await user.click(screen.getByTestId('open-mcp-modal'));
    await user.click(screen.getByTestId('mcp-try'));
    expect((await screen.findByTestId('mcp-result')).textContent).toContain('42');
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(body.params.name).toBe('simulate_architecture');
    expect(body.params.arguments.spec.nodes.length).toBe(PRESETS['commerce-500k'].spec.nodes.length);
  });
});

describe('스튜디오 틀', () => {
  const at = (url: string) => window.history.replaceState(null, '', url);
  beforeEach(() => {
    setViewportWidth(1440);
    localStorage.clear();
    at('/studio');
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    at('/');
  });

  it('opens ?try, ?preset and ?open once and removes them from the address', async () => {
    at('/studio?try=cache-down');
    const first = render(<StrictMode><App /></StrictMode>);
    expect(screen.getByTestId('experiment-cache-down').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('experiment-answer')).toBeTruthy();
    expect(screen.getByTestId('arch-node-product-cache').getAttribute('data-killed')).toBe('true');
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByTestId('experiment-restore'));
    expect(screen.getByTestId('arch-node-product-cache').getAttribute('data-killed')).toBe('false');
    first.unmount();

    at('/studio?preset=realtime-chat');
    const second = render(<StrictMode><App /></StrictMode>);
    expect(screen.getByTestId('arch-node-chat-api')).toBeTruthy();
    expect(screen.getByTestId('preset-menu-trigger').textContent).toContain('실시간 채팅');
    second.unmount();

    for (const [open, testId] of [['mcp', 'mcp-modal'], ['patterns', 'pattern-sheet'], ['how', 'how-sheet']] as const) {
      at(`/studio?open=${open}`);
      const { unmount } = render(<StrictMode><App /></StrictMode>);
      expect(screen.getByTestId(testId)).toBeTruthy();
      expect(window.location.search).toBe('');
      unmount();
    }
  });

  it('ignores unknown requests in the address', () => {
    at('/studio?try=nope&preset=nope&open=admin');
    render(<App />);
    expect(screen.queryByTestId('experiment-answer')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('arch-node-order-db')).toBeTruthy();
  });

  it('continues the same design after a visit to the landing page, unless the address asks for another', () => {
    const memory = { current: null as unknown };
    const first = render(<App memory={memory} />);
    fireEvent.click(screen.getByTestId('part-order-db'));
    fireEvent.click(screen.getByTestId('inspector-kill-btn'));
    fireEvent.change(screen.getByTestId('slider-dau'), { target: { value: '6.5' } });
    const dau = (screen.getByTestId('slider-dau') as HTMLInputElement).value;
    first.unmount();

    const second = render(<App memory={memory} />);
    expect(screen.getByTestId('arch-node-order-db').getAttribute('data-killed')).toBe('true');
    expect((screen.getByTestId('slider-dau') as HTMLInputElement).value).toBe(dau);
    fireEvent.click(screen.getByTestId('canvas-undo'));
    fireEvent.click(screen.getByTestId('canvas-undo'));
    expect(screen.getByTestId('arch-node-order-db').getAttribute('data-killed')).toBe('false');
    second.unmount();

    at('/studio?preset=url-shortener');
    render(<App memory={memory} />);
    expect(screen.getByTestId('arch-node-url-db')).toBeTruthy();
    // 그리던 설계도는 되돌리기로 살릴 수 있다
    fireEvent.click(screen.getByTestId('canvas-undo'));
    expect(screen.getByTestId('arch-node-order-db')).toBeTruthy();
  });

  const MENUS = [
    ['design-menu-trigger', 'fly-design'],
    ['open-add-node', 'add-node-sheet'],
    ['ai-menu-trigger', 'fly-ai'],
    ['save-menu-trigger', 'fly-save'],
    ['share-menu-trigger', 'fly-share'],
    ['link-menu-trigger', 'fly-mcp'],
    ['open-how', 'how-sheet'],
  ] as const;

  it.each([1440, 390])('opens every rail menu at %ipx, closes it with Escape and returns the focus', async (width) => {
    setViewportWidth(width);
    const user = userEvent.setup();
    render(<App />);
    for (const [trigger, panel] of MENUS) {
      const button = screen.getByTestId(trigger);
      expect(button.getAttribute('aria-expanded')).toBe('false');
      await user.click(button);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByTestId(panel).contains(document.activeElement) || width < 1024 || trigger === 'open-how').toBe(true);
      await user.keyboard('{Escape}');
      expect(screen.queryByTestId(panel)).toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(button);
    }
  });

  it('keeps one menu open at a time and closes it by pressing outside or its button again', async () => {
    const user = userEvent.setup();
    render(<App />);
    const design = screen.getByTestId('design-menu-trigger');
    const ai = screen.getByTestId('ai-menu-trigger');
    await user.click(design);
    await user.click(ai);
    expect(screen.queryByTestId('fly-design')).toBeNull();
    expect(screen.getByTestId('fly-ai')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(ai);

    await user.click(design);
    await user.click(screen.getByText('만약에'));
    expect(screen.queryByTestId('fly-design')).toBeNull();
    expect(document.activeElement).toBe(design);

    await user.click(design);
    await user.click(design);
    expect(screen.queryByTestId('fly-design')).toBeNull();

    // 헤더의 설계도 이름도 같은 메뉴를 열고, 초점은 연 버튼으로 돌아간다
    const preset = screen.getByTestId('preset-menu-trigger');
    await user.click(preset);
    expect(screen.getByTestId('fly-design')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(preset);
  });

  it.each([1440, 390])('shows every action somewhere on the screen at %ipx', async (width) => {
    setViewportWidth(width);
    const user = userEvent.setup();
    render(<App />);
    // 꺼진 동작은 검색에 나오지 않으므로 되돌리기와 모두 켜기를 먼저 켠다
    await user.click(screen.getByTestId('experiment-cache-down'));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const wanted = [...document.querySelectorAll<HTMLElement>('[data-command]')].map((el) => el.dataset.command!).filter((id) => !/^(exp|node)-/.test(id));
    expect(wanted.length).toBeGreaterThanOrEqual(25);
    await user.keyboard('{Escape}');

    const shown = new Set<string>();
    const collect = () => document.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => shown.add(el.dataset.action!));
    collect();
    for (const [trigger] of MENUS.slice(0, -1)) {
      await user.click(screen.getByTestId(trigger));
      collect();
      await user.keyboard('{Escape}');
    }
    expect(wanted.filter((id) => !shown.has(id))).toEqual([]);
    expect(shown.has('search')).toBe(true);
  });

  it('previews the same result that pressing the question gives', async () => {
    const user = userEvent.setup();
    render(<App />);
    const { spec, workload } = PRESETS['commerce-500k'];
    for (const exp of buildExperiments(spec, workload)) {
      const short = screen.getByTestId(`preview-${exp.id}`).textContent!;
      const tone = screen.getByTestId(`preview-${exp.id}`).getAttribute('data-tone');
      await user.click(screen.getByTestId(`experiment-${exp.id}`));
      const answer = screen.getByTestId('experiment-answer');
      const expected = answerExperiment(spec, simulate(spec, exp.workload, { killed: exp.killed }));
      expect(answer.getAttribute('data-verdict')).toBe(expected.verdict);
      expect(answer.textContent).toContain(expected.headline);
      expect(answer.closest('[data-tone]')?.getAttribute('data-tone')).toBe(tone);
      if (exp.id === 'find-limit') expect(screen.getByTestId('dau-limit').textContent).toContain(short);
      else if (short.endsWith('%')) expect(answer.textContent).toContain(short);
      else expect(short).toBe(expected.verdict === 'down' ? '멈춤' : '밀림');
      // 질문을 켠 동안에도 미리보기는 그대로다
      expect(screen.getByTestId(`preview-${exp.id}`).textContent).toBe(short);
      await user.click(screen.getByTestId(`experiment-${exp.id}`));
      expect(screen.queryByTestId('experiment-answer')).toBeNull();
      expect(screen.getByTestId('current-answer').textContent).toContain('지금은 버팁니다');
    }
  });

  it('never marks availability below 99% as normal and keeps the label fixed', () => {
    const { spec, workload } = PRESETS['commerce-500k'];
    const base = simulate(spec, workload);
    const { rerender } = render(<KpiHud spec={spec} simResult={{ ...base, maxUtilization: 0.4, availability: 0.9899 }} onSelectNode={() => {}} />);
    const kpi = () => screen.getByTestId('kpi-availability');
    expect(kpi().getAttribute('data-tone')).toBe('bad');
    expect(kpi().textContent).toMatch(/^가용성\d/);
    rerender(<KpiHud spec={spec} simResult={{ ...base, availability: 0.995 }} onSelectNode={() => {}} />);
    expect(kpi().getAttribute('data-tone')).toBe('plain');
    rerender(<KpiHud spec={spec} simResult={{ ...base, availability: 0.995, syncAlive: false }} onSelectNode={() => {}} />);
    expect(kpi().getAttribute('data-tone')).toBe('bad');
  });

  it('shows the previous value next to a changed metric and only one primary button', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByTestId('kpi-p95').textContent).not.toContain('→');
    await user.click(screen.getByTestId('experiment-cache-down'));
    expect(screen.getByTestId('kpi-p95').textContent).toMatch(/76ms →\s*114ms/);
    await user.click(screen.getByTestId('experiment-traffic-10x'));
    expect(screen.getByTestId('experiment-improve')).toBeTruthy();
    expect(document.querySelectorAll('.btn-primary')).toHaveLength(1);
  });

  it('shows the short-prompt error inside the sheet on narrow screens', async () => {
    const user = userEvent.setup();
    setViewportWidth(390);
    render(<App />);
    await user.click(screen.getByTestId('open-nl-popover'));
    await user.type(screen.getByLabelText('만들 서비스 설명'), '짧음');
    await user.click(screen.getByTestId('generate-submit'));
    expect(screen.getByTestId('prompt-sheet').contains(screen.getByTestId('generate-error'))).toBe(true);
    expect(screen.getAllByTestId('generate-error')).toHaveLength(1);
  });

  it('announces the highlighted search result', async () => {
    const user = userEvent.setup();
    setViewportWidth(1440);
    render(<App />);
    await user.keyboard('{Control>}k{/Control}');
    const input = screen.getByRole('combobox');
    await user.keyboard('{ArrowDown}');
    const picked = screen.getAllByRole('option').filter((o) => o.getAttribute('aria-selected') === 'true');
    expect(picked).toHaveLength(1);
    expect(input.getAttribute('aria-activedescendant')).toBe(picked[0]?.id);
  });

  it('leaves the AI panel when another design is opened', async () => {
    const user = userEvent.setup();
    setViewportWidth(1440);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'x' } }), { status: 500 })));
    render(<App />);
    await user.click(screen.getByTestId('ai-improve-cta'));
    const panel = () => screen.queryByRole('region', { name: 'AI 자동 개선' });
    await waitFor(() => expect(panel()).toBeTruthy());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    await user.click(screen.getByTestId('design-menu-trigger'));
    await user.click(screen.getByRole('button', { name: /실시간 채팅/ }));
    expect(panel()).toBeNull();
  });
});
