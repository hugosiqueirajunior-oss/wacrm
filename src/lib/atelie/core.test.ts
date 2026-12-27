import { describe, expect, it } from 'vitest';
import { dayKey, daysLate, parseNumber, pieceCost } from './core';

describe('atelie core', () => {
  it('reads Brazilian and plain numbers', () => {
    expect(parseNumber('R$ 1.234,56')).toBe(1234.56);
    expect(parseNumber('1.234')).toBe(1234);
    expect(parseNumber('12.5')).toBe(12.5);
    expect(parseNumber('-3')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });
  it('keeps days local and counts delays', () => {
    expect(dayKey(1, new Date(2026, 11, 31, 23, 50))).toBe('2027-01-01');
    expect(daysLate('2026-12-24', '2026-12-27')).toBe(3);
    expect(daysLate('2026-12-30', '2026-12-27')).toBe(-3);
  });
  it('splits the price into cost, profit and fee', () => {
    const r = pieceCost({
      id: 'x', porcelain: 38, decal_sheet: 60, pieces_per_sheet: 4, gold: 9, paint: 3, hours: 1,
      hour_rate: 45, firings: 2, firing_cost: 11, packaging: 9, loss_pct: 8, margin_pct: 35, fee_pct: 5,
    });
    expect(r.cost).toBeCloseTo(152.28, 2);
    expect(r.price).toBeCloseTo(253.8, 2);
    expect(r.cost + r.profit + r.price * 0.05).toBeCloseTo(r.price, 6);
  });
});
