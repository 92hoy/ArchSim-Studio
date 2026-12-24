// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import { PRESETS } from '@shared/dsl';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readStudioIntent, studioUrl } from '../lib/nav';
import { buildShareUrl } from '../lib/share';
import { Root } from '../Root';

beforeAll(() => {
  // jsdom의 Blob에는 stream()이 없다
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // @ts-expect-error React Flow가 쓰는 최소 대역
  globalThis.DOMMatrixReadOnly ??= class {
    m22 = 1;
  };
});
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
  window.scrollTo = () => {};
});
afterEach(cleanup);

const at = (url: string) => window.history.replaceState(null, '', url);

describe('Root', () => {
  it('shows the landing page at / and the studio at /studio', async () => {
    at('/');
    const { unmount } = render(<Root />);
    expect(screen.getByTestId('landing')).toBeTruthy();
    expect(document.documentElement.dataset.route).toBe('home');
    unmount();
    at('/studio');
    render(<Root />);
    expect(await screen.findByTestId('top-bar', {}, { timeout: 10_000 })).toBeTruthy();
    expect(screen.queryByTestId('landing')).toBeNull();
    expect(document.documentElement.dataset.route).toBe('studio');
  }, 15_000);

  it('opens an already shared /#s= link in the studio and keeps the hash', async () => {
    const { spec, workload } = PRESETS['url-shortener'];
    const url = new URL(await buildShareUrl({ spec, workload, killed: [] }, 'http://localhost/'));
    at(`/${url.hash}`);
    render(<Root />);
    expect(window.location.pathname).toBe('/studio');
    expect(window.location.hash).toBe(url.hash);
    expect(await screen.findByTestId('arch-node-url-db', {}, { timeout: 10_000 })).toBeTruthy();
    expect(screen.queryByTestId('landing')).toBeNull();
  }, 15_000);

  it('follows the back button', async () => {
    at('/studio');
    render(<Root />);
    await screen.findByTestId('top-bar', {}, { timeout: 10_000 });
    act(() => {
      at('/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(screen.getByTestId('landing')).toBeTruthy());
  }, 15_000);

  it('round-trips known requests and drops unknown ones', () => {
    expect(readStudioIntent(new URL(studioUrl({ try: 'cache-down' }), 'http://x').search)).toEqual({ try: 'cache-down' });
    expect(readStudioIntent('?preset=realtime-chat&open=mcp')).toEqual({ preset: 'realtime-chat', open: 'mcp' });
    expect(readStudioIntent('?try=nope&preset=__proto__&open=admin')).toEqual({});
  });
});
