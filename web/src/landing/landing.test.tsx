// @vitest-environment jsdom
import { KRR_PULSE_URL, PRESETS } from '@shared/dsl';
import { answerExperiment, buildExperiments, simulate } from '@shared/simulator';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PATTERNS } from '../../../scripts/patterns';
import { nodeSummary } from '../components/NodeCardView';
import { VERDICT_TONE } from '../lib/flow';
import { Landing } from './Landing';

const { spec, workload } = PRESETS['commerce-500k'];
const experiments = buildExperiments(spec, workload);
const SHOWN = ['cache-down', 'traffic-10x', 'db-down'] as const;
const answerText = () => screen.getByTestId('landing-answer').textContent;
const href = (el: Element) => el.getAttribute('href');
const part = (id: string) => screen.getByTestId(`landing-node-${id}`);

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.scrollTo = () => {};
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('landing experiments', () => {
  it('starts with the current state and announces it', () => {
    render(<Landing />);
    const now = answerExperiment(spec, simulate(spec, workload));
    expect(answerText()).toBe(`지금은 버팁니다${now.reason}`);
    expect(screen.getByTestId('landing-answer').getAttribute('role')).toBe('status');
  });

  it.each(SHOWN)('%s: preview, answer and cards all match the simulator', (id) => {
    render(<Landing />);
    const e = experiments.find((x) => x.id === id)!;
    const result = simulate(spec, e.workload, { killed: e.killed });
    const answer = answerExperiment(spec, result);
    const button = screen.getByTestId(`landing-try-${id}`);
    const badge = button.querySelector('.badge')!;
    expect(button.textContent).toContain(e.question);
    expect(badge.textContent).toBe(answer.verdict === 'down' ? '멈춤' : `${Math.round(result.maxUtilization * 100)}%`);
    expect(badge.getAttribute('data-tone')).toBe(VERDICT_TONE[answer.verdict]);

    const before = answerText();
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(answerText()).toBe(answer.headline + answer.reason);
    for (const n of spec.nodes) expect(part(n.id).getAttribute('aria-label')).toBe(nodeSummary(n, result.nodes.find((m) => m.id === n.id)!));

    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(answerText()).toBe(before);
  });

  it('turns a part off and on again, but never the client', () => {
    render(<Landing />);
    const before = answerText();
    fireEvent.click(part('order-api'));
    const answer = answerExperiment(spec, simulate(spec, workload, { killed: ['order-api'] }));
    expect(answerText()).toBe(answer.headline + answer.reason);
    expect(part('order-api').getAttribute('aria-label')).toContain('꺼짐');
    fireEvent.click(part('order-api'));
    expect(answerText()).toBe(before);

    fireEvent.click(part('client'));
    expect(part('client').getAttribute('aria-disabled')).toBe('true');
    expect(answerText()).toBe(before);
  });

  it('pressing a part leaves the question and goes back to the original traffic', () => {
    render(<Landing />);
    fireEvent.click(screen.getByTestId('landing-try-traffic-10x'));
    fireEvent.click(part('product-cache'));
    const answer = answerExperiment(spec, simulate(spec, workload, { killed: ['product-cache'] }));
    expect(screen.getByTestId('landing-try-traffic-10x').getAttribute('aria-pressed')).toBe('false');
    expect(answerText()).toBe(answer.headline + answer.reason);
  });

  it('spreads the change 80ms per step', () => {
    render(<Landing />);
    fireEvent.click(part('order-db'));
    const delay = (id: string) => (part(id).firstElementChild as HTMLElement).style.getPropertyValue('--w');
    expect([delay('order-db'), delay('order-api'), delay('lb')]).toEqual(['0ms', '80ms', '160ms']);
  });

  it('fades everything not directly connected while hovering a part', () => {
    const { container } = render(<Landing />);
    const faded = (id: string) => part(id).parentElement!.classList.contains('faded');
    // jsdom에는 PointerEvent의 pointerType이 없을 수 있어 직접 넣는다
    const over = new MouseEvent('pointerover', { bubbles: true });
    Object.defineProperty(over, 'pointerType', { value: 'mouse' });
    fireEvent(part('order-mq'), over);
    expect(['order-api', 'order-mq', 'order-worker'].map(faded)).toEqual([false, false, false]);
    expect(['client', 'cdn', 'order-db'].map(faded)).toEqual([true, true, true]);
    expect(container.querySelector('[data-edge="lb-order-api"]')!.classList.contains('faded')).toBe(true);
    expect(container.querySelector('[data-edge="order-mq-order-worker"]')!.classList.contains('faded')).toBe(false);
    fireEvent.pointerOut(part('order-mq'));
    expect(container.querySelectorAll('.faded')).toHaveLength(0);
  });

  it('stacks the lanes on a phone', () => {
    window.innerWidth = 390;
    render(<Landing />);
    expect(screen.getByTestId('landing-blueprint').dataset.direction).toBe('TB');
  });
});

describe('landing links', () => {
  it('carries the chosen question to the studio', () => {
    render(<Landing />);
    const open = () => screen.getAllByRole('link', { name: '스튜디오 열기' }).map(href);
    expect(open()).toEqual(['/studio', '/studio', '/studio']);
    fireEvent.click(screen.getByTestId('landing-try-cache-down'));
    expect(open()).toEqual(Array(3).fill('/studio?try=cache-down'));
    fireEvent.click(screen.getByTestId('landing-open-studio'));
    expect(window.location.pathname + window.location.search).toBe('/studio?try=cache-down');
  });

  it('opens each preset in the studio', () => {
    render(<Landing />);
    for (const id of Object.keys(PRESETS)) expect(href(screen.getByTestId(`landing-preset-${id}`))).toBe(`/studio?preset=${id}`);
    fireEvent.click(screen.getByTestId('landing-preset-realtime-chat'));
    expect(window.location.pathname + window.location.search).toBe('/studio?preset=realtime-chat');
  });

  it('gives every menu and footer item a real destination', () => {
    const { container } = render(<Landing />);
    const links = (name: string) => within(screen.getByRole('navigation', { name })).getAllByRole('link').map((a) => [a.textContent, href(a)]);
    const repo = 'https://github.com/92hoy/ArchSim-Studio';
    expect(links('대문 메뉴')).toEqual([['하는 일', '#do'], ['예시 설계도', '#ex'], ['AI 도구 연결', '#mcp'], ['KRR Pulse', KRR_PULSE_URL], ['GitHub', repo]]);
    expect(links('스튜디오')).toEqual([['스튜디오 열기', '/studio'], ['예시 설계도', '#ex'], [`설계 패턴 ${PATTERNS.length}개`, '/studio?open=patterns'], ['작동 원리', '/studio?open=how']]);
    expect(links('연결')).toEqual([['MCP 연결', '/studio?open=mcp'], ['KRR Pulse', KRR_PULSE_URL]]);
    expect(links('프로젝트')).toEqual([['GitHub 소스 코드', repo], ['아키텍처 문서', `${repo}/blob/main/docs/architecture.md`], ['계산 방식', `${repo}/blob/main/docs/specs/simulator-math.md`]]);
    for (const a of container.querySelectorAll('a')) {
      expect(href(a)).toBeTruthy();
      if (href(a)!.startsWith('#')) expect(container.querySelector(href(a)!)).not.toBeNull();
      if (href(a)!.startsWith('http')) expect(a.target).toBe('_blank');
    }
  });

  it('copies the MCP command and says when it could not', async () => {
    render(<Landing />);
    const button = screen.getByTestId('landing-copy-mcp');
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    fireEvent.click(button);
    expect(await screen.findByText('복사됨')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(`claude mcp add --transport http archsim-studio ${window.location.origin}/mcp`);
    fireEvent.click(button);
    expect(await screen.findByText(/직접 복사해 주세요/)).toBeTruthy();
  });
});

describe('phone menu', () => {
  const setup = async () => {
    const user = userEvent.setup();
    render(<Landing />);
    const toggle = screen.getByRole('button', { name: '메뉴 열기' });
    const menu = screen.getByRole('navigation', { name: '대문 메뉴' });
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe(menu.id);
    expect(menu.dataset.open).toBe('true');
    expect(menu.contains(document.activeElement)).toBe(true);
    const closed = () => {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(menu.dataset.open).toBe('false');
    };
    return { user, toggle, menu, closed };
  };

  it('closes with Escape and returns focus', async () => {
    const { user, toggle, closed } = await setup();
    await user.keyboard('{Escape}');
    closed();
    expect(document.activeElement).toBe(toggle);
  });

  it('closes when an item is chosen and returns focus', async () => {
    const { user, toggle, menu, closed } = await setup();
    await user.click(within(menu).getByRole('link', { name: '하는 일' }));
    closed();
    expect(document.activeElement).toBe(toggle);
  });

  it('closes on a press outside or on the button itself', async () => {
    const { user, toggle, closed } = await setup();
    fireEvent.pointerDown(screen.getByRole('heading', { level: 1 }));
    closed();
    expect(document.activeElement).toBe(toggle);
    await user.click(toggle);
    await user.click(toggle);
    closed();
  });
});
