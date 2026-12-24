// The page is public: it must never hold a purchase, and must never push the good server backups out.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('embedded purchases', () => {
  it('has none', () => {
    expect(HTML).toMatch(/^const SEED_TXS=\[\];$/m); // V2 reads this line
    expect(HTML).not.toMatch(/"acct":"(Revolut|Neverless)"/);
  });
  it('never saves an empty or lost list to the server', () => {
    const src = HTML.match(/const LS=\{[\s\S]*?\n  meta\(\)/)[0].replace(/\n  meta\(\)$/, '\n}; return LS;'), sent = [];
    const make = (state) => new Function('state', 'localStorage', 'fetch', 'PULSE_WORKER_URL', 'APP_SECRET', src)(state, { setItem() {} }, async (u, o) => { sent.push(o); }, '', '');
    make({ txs: [] }).save(); make({ txs: [{ a: 1 }], usedFallbackSeed: true }).save(); expect(sent).toHaveLength(0);
    make({ txs: [{ a: 1 }] }).save(); expect(sent).toHaveLength(1);
  });
});
