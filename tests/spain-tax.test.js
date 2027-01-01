import { describe, it, expect, beforeAll } from 'vitest';
import { extractFunctions, extractConst, evalInScope } from './helpers/extract.js';

describe('Spain tax estimate', () => {
  let s;
  beforeAll(() => {
    s = evalInScope([extractConst('ES_BRACKETS'), extractFunctions('esTax', 'esSavings', 'esFifo', 'esTake')].join('\n'), {});
  });
  const tx = (date, type, qty, eur, asset = 'BTC') => ({ date, type, qty, eur, asset });

  it('applies the savings brackets progressively', () => {
    expect(s.esTax(0)).toBe(0);
    expect(s.esTax(-50)).toBe(0);
    expect(s.esTax(6000)).toBeCloseTo(1140);
    expect(s.esTax(20000)).toBeCloseTo(4080);
    expect(s.esTax(100000)).toBeCloseTo(21880);
    expect(s.esTax(400000)).toBeCloseTo(1140 + 9240 + 34500 + 27000 + 30000);
  });

  it('offsets a loss against at most 25% of income and carries the rest', () => {
    const r = s.esSavings(-1000, 2000);
    expect(r.base).toBe(1500);
    expect(r.carry).toBe(500);
    expect(s.esSavings(-100, 2000).carry).toBe(0);
  });

  it('sells the oldest lots first, whatever the order they were saved in', () => {
    const r = s.esFifo([tx('2026-05-01', 'buy', 1, 200), tx('2026-04-01', 'buy', 1, 100), tx('2026-06-01', 'sell', 1.5, 300)]);
    expect(r.years['2026']).toBeCloseTo(450 - 200);
    expect(r.lots.BTC).toEqual([{ qty: 0.5, eur: 200 }]);
    expect(r.missing).toEqual({});
  });

  it('flags sells with no matching buy and does not count them as gain', () => {
    const r = s.esFifo([tx('2026-04-01', 'buy', 1, 100), tx('2026-04-02', 'sell', 2, 150)]);
    expect(r.years['2026']).toBeCloseTo(50);
    expect(r.missing.BTC).toBeCloseTo(1);
  });

  it('a preview does not change the lots', () => {
    const lots = [{ qty: 2, eur: 10 }];
    expect(s.esTake(lots, 1).cost).toBe(10);
    expect(lots).toEqual([{ qty: 2, eur: 10 }]);
  });
});
