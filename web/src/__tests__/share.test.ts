import { PRESETS } from '@shared/dsl';
import { describe, expect, it } from 'vitest';
import { buildShareUrl, parseState, readShareHash, serializeState } from '../lib/share';

const preset = PRESETS['commerce-500k'];
const state = { spec: preset.spec, workload: preset.workload, killed: ['order-db'] };

describe('share links', () => {
  it('round-trips the whole design through the URL hash', async () => {
    const url = await buildShareUrl(state, 'https://example.test/#old');
    expect(url.startsWith('https://example.test/#s=')).toBe(true);
    expect(await readShareHash(new URL(url).hash)).toEqual({ ok: true, state });
  });

  it('round-trips JSON export and rejects invalid designs', () => {
    expect(parseState(serializeState(state))).toEqual({ ok: true, state });
    expect(parseState('{').ok).toBe(false);
    expect(parseState(JSON.stringify({ spec: { ...preset.spec, nodes: [] } })).ok).toBe(false);
  });

  it('ignores unrelated hashes and reports damaged links', async () => {
    expect(await readShareHash('#other')).toBeNull();
    expect((await readShareHash('#s=broken'))?.ok).toBe(false);
  });
});
