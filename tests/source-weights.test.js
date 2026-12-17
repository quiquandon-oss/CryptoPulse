import { describe, it, expect } from 'vitest';
import { extractConst, extractFunctions, evalInScope, getFullScriptSource } from './helpers/extract.js';

// Source-weight consistency: the weight shown in Settings is the weight the
// composite uses; unavailable sources (hloi without 24h history) are excluded.
function scope(overrides = {}, confOverrides = {}) {
  return evalInScope(
    [extractConst('COMPOSITE_SOURCES_DEFAULTS'),
     extractFunctions('validConfidence', 'loadSentimentWeights', 'saveSentimentConfidence', 'computeComposite', 'computeCompositeBreakdown', 'sourceWeightTable')].join('\n\n'),
    { localStorage: { getItem: (k) => (k === 'cp2_sentiment_weights' ? JSON.stringify(overrides) : k === 'cp2_sentiment_confidence' ? JSON.stringify(confOverrides) : null), setItem() {} } }
  );
}

describe('source registry', () => {
  const { COMPOSITE_SOURCES_DEFAULTS } = scope();
  it('has unique ids, valid weights/confidence, and hloi / riskregime at their documented 4 / 0.3', () => {
    const ids = COMPOSITE_SOURCES_DEFAULTS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(23);
    for (const s of COMPOSITE_SOURCES_DEFAULTS) {
      expect(s.weight).toBeGreaterThan(0);
      expect(s.confidence).toBeGreaterThan(0);
      expect(s.confidence).toBeLessThanOrEqual(1);
    }
    expect(COMPOSITE_SOURCES_DEFAULTS.find(s => s.id === 'hloi')).toMatchObject({ weight: 4, confidence: 0.3 });
    expect(COMPOSITE_SOURCES_DEFAULTS.find(s => s.id === 'riskregime')).toMatchObject({ weight: 4, confidence: 0.3 });
  });
  it('uses the owner-approved 2026-12-17 BTC source-weight allocation in production defaults', () => {
    const expectedEffective = {
      fng: 13.48651349, funding: 15.58441558, longshort: 4.1958042, cryptonews: 7.19280719,
      macrogeo: 5.39460539, geopolitics: 3.7962038, regulatory: 4.2957043, sosovalue: 11.38861139,
      onchain: 4.1958042, oil: 1.6983017, yield10y: 2.7972028, usd: 3.8961039,
      nasdaq: 3.6963037, sp500: 3.4965035, ninemag: 2.6973027, etfflows: 8.69130869,
      hypefunding: 1.1988012, gold: 1.3986014, strc: 0.8991009,
    };
    for (const [id, effective] of Object.entries(expectedEffective)) {
      const source = COMPOSITE_SOURCES_DEFAULTS.find(s => s.id === id);
      expect(source).toBeTruthy();
      expect(source.weight * source.confidence).toBeCloseTo(effective, 5);
    }
    expect(Object.values(expectedEffective).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    for (const [id, expected] of Object.entries({
      global: [6, 1], foufi: [6, 0.4], hloi: [4, 0.3], riskregime: [4, 0.3],
    })) {
      expect(COMPOSITE_SOURCES_DEFAULTS.find(s => s.id === id)).toMatchObject({
        weight: expected[0], confidence: expected[1],
      });
    }
  });
  it('publishes the new production weight version', () => {
    const version = evalInScope(extractConst('COMPOSITE_WEIGHTS_VERSION') + '\nfunction __v(){return COMPOSITE_WEIGHTS_VERSION;}', {}).__v();
    expect(version).toBe('2026-12-17-btc-30d-reweight');
  });
  it('every configured source has a fetch job in the composite, and no job lacks a configured source', () => {
    const src = getFullScriptSource();
    const fn = src.slice(src.indexOf('async function computeAndSyncCompositeScore'), src.indexOf('const composite=computeComposite(active);'));
    const body = fn.slice(0, fn.indexOf('await Promise.all(jobs.map'));
    const jobIds = [...body.matchAll(/\[\s*'([a-z0-9]+)'\s*,/g)].map(m => m[1]);
    // gold depends on the equities score, so it is computed after the job batch.
    for (const m of fn.matchAll(/sourceValues\.([a-z0-9]+)=await/g)) jobIds.push(m[1]);
    expect(new Set(jobIds)).toEqual(new Set(COMPOSITE_SOURCES_DEFAULTS.map(s => s.id)));
  });
});

describe('displayed weight = calculation weight', () => {
  it('slider share equals the breakdown share when every source answers', () => {
    const s = scope();
    const sources = s.loadSentimentWeights();
    const table = s.sourceWeightTable(sources);
    const active = sources.map(x => ({ ...x, baseWeight: x.weight, value: { score: 60 } }));
    const b = s.computeCompositeBreakdown(active, sources, {});
    for (const r of table) expect(b.rows.find(x => x.id === r.id).effectiveWeightPct).toBeCloseTo(r.effectiveSharePct, 9);
    expect(table.reduce((a, r) => a + r.effectiveSharePct, 0)).toBeCloseTo(100, 9);
    expect(b.composite).toBe(s.computeComposite(active));
  });
  it('a Settings override changes both the displayed share and the calculation; unknown ids are ignored', () => {
    const s = scope({ fng: 0, notasource: 50 });
    const sources = s.loadSentimentWeights();
    expect(sources.find(x => x.id === 'fng').weight).toBe(0);
    expect(sources.some(x => x.id === 'notasource')).toBe(false);
    expect(s.sourceWeightTable(sources).find(r => r.id === 'fng').effectiveSharePct).toBe(0);
  });
});

describe('hloi exclusion', () => {
  it('without hloi the composite and shares are exactly those of the other sources, and hloi is listed as excluded', () => {
    const s = scope();
    const sources = s.loadSentimentWeights();
    const others = sources.filter(x => x.id !== 'hloi').map(x => ({ ...x, baseWeight: x.weight, value: { score: 40 + (x.weight % 30) } }));
    const b = s.computeCompositeBreakdown(others, sources, { hloi: { message: 'hl-oi INSUFFICIENT_HISTORY: need 24h' } });
    expect(b.rows.some(r => r.id === 'hloi')).toBe(false);
    expect(b.missing).toEqual([{ id: 'hloi', label: sources.find(x => x.id === 'hloi').label, baseWeight: 4, reason: 'hl-oi INSUFFICIENT_HISTORY: need 24h' }]);
    expect(b.composite).toBe(s.computeComposite(others));
    const tableWithout = s.sourceWeightTable(sources.filter(x => x.id !== 'hloi'));
    for (const r of tableWithout) expect(b.rows.find(x => x.id === r.id).effectiveWeightPct).toBeCloseTo(r.effectiveSharePct, 9);
    const total = sources.reduce((a, x) => a + x.weight, 0);
    expect(b.completeness).toBeCloseTo((total - 4) / total, 9);
  });
});

describe('automatic weighting apply gate', () => {
  const { weightAdaptationApplicable } = evalInScope(
    [extractConst('COMPOSITE_WEIGHTS_VERSION'), extractFunctions('weightAdaptationApplicable')].join('\n\n'), {});
  // The gate requires the worker's defaults version to equal this page's current one.
  const COMPOSITE_WEIGHTS_VERSION = evalInScope(extractConst('COMPOSITE_WEIGHTS_VERSION') + '\nfunction __v(){return COMPOSITE_WEIGHTS_VERSION;}', {}).__v();
  const base = { defaults_version: COMPOSITE_WEIGHTS_VERSION, policy: { minFactor: 0.5, maxFactor: 1.5 }, defaults: { fng: [14, 1], usd: [8, 0.6] },
    latest: { run_ts: 1, changed: ['fng'], weights: { fng: [15.4, 1], usd: [8, 0.6] } }, evaluation: { verdict: 'IMPROVED', samples_after: 40 } };
  it('allows apply only for an out-of-sample IMPROVED proposal within bounds and matching defaults', () => {
    expect(weightAdaptationApplicable(base).ok).toBe(true);
    expect(weightAdaptationApplicable({ ...base, evaluation: { verdict: 'NO_DIFFERENCE', samples_after: 40 } }).ok).toBe(false);
    expect(weightAdaptationApplicable({ ...base, evaluation: null }).ok).toBe(false);
    expect(weightAdaptationApplicable({ ...base, defaults_version: 'old' }).why).toMatch(/differ/);
    expect(weightAdaptationApplicable({ ...base, latest: { ...base.latest, weights: { fng: [30, 1], usd: [8, 0.6] } } }).why).toMatch(/outside policy/);
    expect(weightAdaptationApplicable(null).ok).toBe(false);
  });
});
