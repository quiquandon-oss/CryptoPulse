// The page is public: it must never hold a purchase, and must never replace the good server backup with an empty or damaged list.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cut = (a, b) => { const i = HTML.indexOf(a), j = HTML.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return HTML.slice(i, j); };
const row = (o) => ({ date: '2026-05-08', asset: 'LINK', type: 'buy', qty: 2, price: 9, ccy: 'EUR', ...o }), GOOD = [row()], OTHER = [row({ date: '2026-05-09', asset: 'BTC', qty: 1 })];

// Runs the real storage code and the real start of the page, up to the first drawing.
async function start(saved, server, more = {}) {
  const store = { ...(saved === null ? {} : { cp2_txs: saved }), ...more }, posts = [], state = { tCcy: 'EUR', tType: 'buy', fx: 1.1, capTxOpen: new Set() };
  const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const fetch = async (u, o) => { if (o?.method === 'POST') { const b = JSON.parse(o.body), answer = server?.post?.(b) ?? { ok: true }; if (answer.ok) posts.push(b.txs); return { json: async () => answer }; } if (server === 'down') throw new Error('offline'); const d = await (typeof server === 'function' ? server() : server); return { json: async () => ({ version: 0, ...d }) }; };
  const code = cut('const LOGIN_KEY=', '// A complete list: each row') + cut('function goodDay(', '\n  meta(){') + '\n};\n' + cut('async function init(){', '  setCcy(state.ccy)') + '\n}\n' + cut('async function saveDca(){', '/* ---- chart detail modal') + '\nreturn {LS,init,saveDca,afterLogin};';
  const none = () => {}, field = { '#d_asset': 'LINK', '#d_qty': '3', '#d_price': '10', '#d_date': '2026-06-01', '#d_account': 'Revolut' }, names = ['state', 'localStorage', 'fetch', 'PULSE_WORKER_URL', 'APP_SECRET', 'META', 'PRICE_HISTORY', 'hydrate', 'SEED_TXS', '$', 'toast', 'buildMobileNav', 'wire', 'paintNav', 'wireSwipeNav', 'wireManualNewsPanel', 'fxOnLive', 'uid', 'NOW', 'FX0', 'preview', 'render', 'setView'];
  const app = new Function(...names, code)(state, localStorage, fetch, '', '', {}, {}, (x) => x, [], (k) => (field[k] ? { value: field[k] } : null), none, none, none, none, none, none, async () => 1.1, () => 'new', () => '2026-06-01', 1.1, none, none, none);
  await app.init(); await new Promise((r) => setTimeout(r)); return { state, store, posts, LS: app.LS, saveDca: app.saveDca, afterLogin: app.afterLogin };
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

const NONE = { ok: true, found: false };
const BAD = { nothing: null, empty: '[]', null: 'null', 'broken text': '[{"date":', 'an object': '{"a":1}', 'a bad row': JSON.stringify([...OTHER, { asset: 'BTC' }]), 'a zero quantity': JSON.stringify([{ ...OTHER[0], qty: 0 }]), 'a null row': '[null]' };
for (const [k, o] of Object.entries({ 'no price': { price: undefined }, 'a null price': { price: null }, 'a price as text': { price: '9' }, 'a negative price': { price: -1 }, 'another currency': { ccy: 'IDR' }, 'a bad day': { date: '2026-02-30' }, 'a day as text': { date: 'May 8, 2026' }, 'no coin': { asset: '' } })) BAD[k] = JSON.stringify([...OTHER, row(o)]);
BAD['an endless price'] = JSON.stringify([row()]).replace('"price":9', '"price":1e999');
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
  it('backs up a good list when no purchase of the server is lost', async () => {
    for (const txs of [OTHER, [...OTHER, ...GOOD]]) for (const server of [NONE, { ok: true, found: true, txs: OTHER }]) {
      const { state, posts, store } = await start(JSON.stringify(txs), server); expect(state.txs).toEqual(txs); expect(posts).toEqual([txs]); expect(Number(store.cp2_last_backup)).toBeGreaterThan(0);
    }
  });
  it('changes nothing when the lists differ or the server gives no clear answer', async () => {
    for (const server of [{ ok: true, found: true, txs: GOOD }, { ok: true, found: true, txs: [...OTHER, ...OTHER] }, { ok: true, found: true, txs: [row({ asset: 'BTC', date: '2026-05-09', qty: 1, price: 8 })] }, 'down', { ok: false }]) {
      const { state, posts, store } = await start(JSON.stringify(OTHER), server); expect(posts).toHaveLength(0); expect(state.txs).toEqual(OTHER); expect(JSON.parse(store.cp2_txs)).toEqual(OTHER);
    }
  });
  it('accepts an old row without a currency', async () => {
    const list = JSON.parse(JSON.stringify([row({ ccy: undefined })])); const { state, posts } = await start(JSON.stringify(list), NONE); expect(state.txs).toEqual(list); expect(posts).toEqual([list]);
  });
  it('accepts a reward with the price 0', async () => {
    const list = [row({ price: 0, isReward: true })]; const { state } = await start(JSON.stringify(list), 'down'); expect(state.txs).toEqual(list);
  });
});

const wait = () => new Promise((r) => setTimeout(r));
describe('a purchase after an empty start', () => {
  const byHand = async (a) => { await a.saveDca(); await wait(); }, byFile = async (a) => { a.state.txs.push(row({ id: 'f' })); a.LS.save(); await wait(); };
  for (const [name, add] of [['added by hand', byHand], ['from a file', byFile]]) {
    it(`is backed up one time when the server has no backup: ${name}`, async () => {
      const a = await start(null, NONE); expect(a.posts).toHaveLength(0); await add(a);
      expect(a.posts).toHaveLength(1); expect(a.posts[0]).toHaveLength(1); expect(a.state.usedFallbackSeed).toBe(false); expect(a.store.cp2_backup_hold).toBeUndefined();
    });
    it(`never replaces a longer backup that could not be read at the start: ${name}`, async () => {
      let up = false; const a = await start(null, () => { if (!up) throw new Error('offline'); return { ok: true, found: true, txs: [...GOOD, ...OTHER] }; });
      await add(a); expect(a.posts).toHaveLength(0); // the server is still down
      up = true; a.LS.save(); await wait(); expect(a.posts).toHaveLength(0); expect(a.store.cp2_backup_hold).toBe('1');
      a.state.txs.push(row({ id: 'g' }), row({ id: 'h' })); a.LS.save(); await wait(); expect(a.posts).toHaveLength(0); // longer, but not the same purchases
      a.state.txs.push(...OTHER); a.LS.save(); await wait(); expect(a.posts).toHaveLength(1);
    });
  }
  it('keeps the hold after a reload', async () => {
    const { posts, store } = await start(JSON.stringify(GOOD), { ok: true, found: true, txs: [...GOOD, ...OTHER] }, { cp2_backup_hold: '1' });
    expect(posts).toHaveLength(0); expect(store.cp2_backup_hold).toBe('1');
  });
  it('uses the real import code: the list is saved after the new rows are added', () => {
    expect(HTML).toMatch(/state\.txs\.push\(\.\.\.newTxs\);\s*_lastImportIds=[^;]+;\s*LS\.save\(\)/);
  });
});

describe('after a login', () => {
  const LOCKED = { ok: false, error: 'login_needed' };
  const run = async (saved, list) => { let open = false; const a = await start(saved, () => (open ? { ok: true, found: true, txs: list } : LOCKED)); expect(a.posts).toHaveLength(0); open = true; return a; };
  it('an empty browser gets the server list and writes nothing', async () => {
    const a = await run(null, GOOD); await a.afterLogin(); expect(a.state.txs).toEqual(GOOD); expect(a.posts).toHaveLength(0); expect(a.store.cp2_backup_hold).toBeUndefined();
  });
  it('an old or different list never replaces the server list, with the same count, more rows or fewer rows', async () => {
    for (const mine of [OTHER, [...OTHER, ...OTHER, ...OTHER]]) for (const server of [GOOD, [...GOOD, ...OTHER, ...GOOD, ...GOOD]]) {
      const a = await run(JSON.stringify(mine), server); await a.afterLogin(); a.LS.save(); await wait();
      expect(a.posts).toHaveLength(0); expect(a.state.txs).toEqual(mine); expect(a.store.cp2_backup_hold).toBe('1');
    }
  });
  it('a purchase by hand after an empty start does not replace a list of one other purchase', async () => {
    const a = await run(null, OTHER); await a.saveDca(); await wait(); await a.afterLogin(); expect(a.posts).toHaveLength(0); expect(a.state.txs).toHaveLength(1);
  });
});

describe('two devices with the same login', () => {
  // One server for all devices. It keeps every list, as the real one keeps the last ten.
  const shared = (first) => { const s = { lists: [first], refused: 0 }; s.read = async () => { const d = { ok: true, found: true, version: s.lists.length, txs: JSON.parse(JSON.stringify(s.lists.at(-1))) }; await s.gate?.(); return d; }; s.read.post = (b) => { if (b.version !== s.lists.length) { s.refused++; return { ok: false, error: 'changed' }; } s.lists.push(JSON.parse(JSON.stringify(b.txs))); return { ok: true }; }; return s; };
  const open = async (s, saved) => { const a = await start(saved, s.read); a.edit = async (f) => { f(a.state.txs); a.LS.save(); await wait(); await wait(); }; return a; };
  const BASE = [...GOOD, ...OTHER], NEW = row({ date: '2026-06-02', asset: 'ETH' });
  it('an old open page cannot replace the new purchase of the other device', async () => {
    const s = shared(BASE), A = await open(s, JSON.stringify(BASE)), B = await open(s, JSON.stringify(BASE));
    await B.edit((l) => l.push(NEW)); expect(s.lists.at(-1)).toContainEqual(NEW); const n = s.lists.length;
    for (const change of [(l) => { l[0].qty = 5; }, (l) => l.push(row({ asset: 'HYPE' })), (l) => l.pop()]) await A.edit(change);
    expect(s.lists).toHaveLength(n); expect(s.lists.at(-1)).toContainEqual(NEW);
    expect(JSON.parse(A.store.cp2_txs)[0].qty).toBe(5); expect(A.store.cp2_backup_hold).toBe('1');
  });
  it('two devices that read the same list at the same moment: one is refused, and both lists stay', async () => {
    const s = shared(BASE), A = await open(s, JSON.stringify(BASE)), B = await open(s, JSON.stringify(BASE)), n = s.lists.length;
    // Both reads must be done before one of the two may write.
    let reads = 0, go; const both = new Promise((r) => { go = r; }); s.gate = () => { if (++reads === 2) go(); return both; };
    B.state.txs.push(NEW); A.state.txs[0].qty = 5; B.LS.save(); A.LS.save(); for (let i = 0; i < 6; i++) await wait();
    expect(s.refused).toBe(1); expect(s.lists).toHaveLength(n + 1); expect(s.lists.at(-1)).toEqual(B.state.txs);
    expect(JSON.parse(A.store.cp2_txs)[0].qty).toBe(5); expect(A.store.cp2_backup_hold).toBe('1'); expect(B.store.cp2_backup_hold).toBeUndefined();
  });
  it('writes nothing when the server gives no version', async () => {
    const a = await start(JSON.stringify(OTHER), { ...NONE, version: undefined }); expect(a.posts).toHaveLength(0);
  });
  it('one device can still add, change and delete, also many times at once', async () => {
    const s = shared(BASE), A = await open(s, JSON.stringify(BASE));
    await A.edit((l) => l.push(NEW)); await A.edit((l) => { l[0].qty = 5; }); await A.edit((l) => l.splice(1, 1));
    expect(s.lists.at(-1)).toEqual(A.state.txs); expect(A.state.txs).toHaveLength(2);
    A.state.txs.push(row({ qty: 8 })); A.LS.save(); A.state.txs.pop(); A.LS.save(); A.state.txs[0].qty = 6; A.LS.save(); for (let i = 0; i < 6; i++) await wait();
    expect(s.lists.at(-1)).toEqual(A.state.txs); expect(A.store.cp2_backup_hold).toBeUndefined();
  });
  it('an emptied browser forgets what it knew', async () => {
    const s = shared(BASE), A = await open(s, JSON.stringify(BASE)), seen = A.store.cp2_backup_seen; expect(seen).toBeTruthy();
    const b = await start('[]', { ok: false }, { cp2_backup_seen: seen }); expect(b.store.cp2_backup_seen).toBeUndefined();
  });
});

describe('the private routes', () => {
  it('are used in one way only, which sends the login', () => {
    for (const route of ['txs-backup', 'portfolio-log', 'portfolio-history']) for (const [, name] of HTML.matchAll(new RegExp('\\b(\\w+)\\(`\\$\\{PULSE_WORKER_URL\\}/' + route, 'g'))) expect(name).toBe('privateFetch');
    expect(HTML.match(/privateFetch\(`/g).length).toBe(5);
  });
  it('send a valid login, and a refusal ends it and asks for a new one', async () => {
    const run = async (login, status) => {
      const store = login ? { cp_login: JSON.stringify(login) } : {}, state = {}, sent = [];
      const localStorage = { getItem: (k) => store[k] ?? null, removeItem: (k) => { delete store[k]; } }, fetch = async (u, o) => { sent.push(o.headers); expect(o.cache).toBe('no-store'); return { status }; };
      await new Function('localStorage', 'fetch', 'state', '$', 'APP_SECRET', cut('const LOGIN_KEY=', '// A complete list: each row') + '\nreturn privateFetch;')(localStorage, fetch, state, () => null, 'k')('u', { headers: { A: '1' } });
      return { auth: sent[0].Authorization, a: sent[0].A, ask: !!state.needLogin, kept: 'cp_login' in store };
    };
    const good = { token: 't', expires: Date.now() + 1e6 };
    expect(await run(good, 200)).toEqual({ auth: 'Bearer t', a: '1', ask: false, kept: true });
    expect(await run(good, 401)).toEqual({ auth: 'Bearer t', a: '1', ask: true, kept: false });
    expect(await run({ ...good, expires: 1 }, 200)).toEqual({ auth: undefined, a: '1', ask: false, kept: true });
    expect(await run(null, 503)).toEqual({ auth: undefined, a: '1', ask: false, kept: false });
  });
});
