// The page is public: it must never hold a purchase, and must never replace the good server backup with an empty or damaged list.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cut = (a, b) => { const i = HTML.indexOf(a), j = HTML.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return HTML.slice(i, j); };
const GOOD = [{ date: '2026-05-08', asset: 'LINK', type: 'buy', qty: 2 }], OTHER = [{ date: '2026-05-09', asset: 'BTC', type: 'buy', qty: 1 }];

// Runs the real storage code and the real start of the page, up to the first drawing.
async function start(saved, server) {
  const store = saved === null ? {} : { cp2_txs: saved }, posts = [], state = {};
  const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const fetch = async (u, o) => { if (o?.method === 'POST') { posts.push(JSON.parse(o.body).txs); return { json: async () => ({ ok: true }) }; } if (server === 'down') throw new Error('offline'); return { json: async () => server }; };
  const code = cut('function goodTxs(', '\n  meta(){') + '\n};\n' + cut('async function init(){', '  setCcy(state.ccy)') + '\n}\nreturn {LS,init};';
  const none = () => {}, names = ['state', 'localStorage', 'fetch', 'PULSE_WORKER_URL', 'APP_SECRET', 'META', 'PRICE_HISTORY', 'hydrate', 'SEED_TXS', '$', 'toast', 'buildMobileNav', 'wire', 'paintNav', 'wireSwipeNav', 'wireManualNewsPanel'];
  const app = new Function(...names, code)(state, localStorage, fetch, '', '', {}, {}, (x) => x, [], () => null, none, none, none, none, none, none);
  await app.init(); await new Promise((r) => setTimeout(r)); return { state, store, posts, LS: app.LS };
}

describe('embedded purchases', () => {
  it('has none', () => {
    expect(HTML).toMatch(/^const SEED_TXS=\[\];$/m); // V2 reads this line
    expect(HTML).not.toMatch(/"acct":"(Revolut|Neverless)"/);
  });
  it('writes the server backup in one guarded place only', () => {
    expect(HTML.match(/\/txs-backup`,\{method:'POST'/g)).toHaveLength(1);
  });
});

const BAD = { nothing: null, empty: '[]', null: 'null', 'broken text': '[{"date":', 'an object': '{"a":1}', 'a bad row': JSON.stringify([...OTHER, { asset: 'BTC' }]), 'a zero quantity': JSON.stringify([{ ...OTHER[0], qty: 0 }]), 'a null row': '[null]' };
describe('the start of the page', () => {
  for (const [name, saved] of Object.entries(BAD)) {
    it(`recovers from the server when the browser holds: ${name}`, async () => {
      const { state, store, posts } = await start(saved, { ok: true, found: true, txs: GOOD });
      expect(state.txs).toEqual(GOOD); expect(JSON.parse(store.cp2_txs)).toEqual(GOOD); for (const p of posts) expect(p).toEqual(GOOD);
      expect(store.cp2_txs_damaged).toBe(['nothing', 'empty', 'null'].includes(name) ? undefined : saved);
    });
    it(`writes no backup when the server cannot help and the browser holds: ${name}`, async () => {
      for (const server of ['down', { ok: true, found: false }, { ok: true, found: true, txs: [] }, { ok: true, found: true, txs: [{}] }]) {
        const { state, posts, LS } = await start(saved, server); LS.save(); await new Promise((r) => setTimeout(r));
        expect(state.txs).toEqual([]); expect(state.usedFallbackSeed).toBe(true); expect(posts).toHaveLength(0);
      }
    });
  }
  it('keeps and backs up a good list', async () => {
    const { state, posts, store } = await start(JSON.stringify(OTHER), { ok: true, found: true, txs: GOOD });
    expect(state.txs).toEqual(OTHER); expect(posts).toEqual([OTHER]); expect(Number(store.cp2_last_backup)).toBeGreaterThan(0);
  });
});
