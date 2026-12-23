import { describe, expect, it } from 'vitest';
import {
  calculateNormalizedTrend,
  getDaysInMonth,
  getElapsedDaysInMonth,
  getPreviousMonth,
} from './normalized-trend.js';

describe('normalized-trend', () => {
  it('computes days in month including leap years', () => {
    expect(getDaysInMonth('2024-02')).toBe(29);
    expect(getDaysInMonth('2026-02')).toBe(28);
    expect(getDaysInMonth('2026-12')).toBe(31);
  });

  it('computes previous month across year boundaries', () => {
    expect(getPreviousMonth('2026-01')).toBe('2025-12');
    expect(getPreviousMonth('2026-12')).toBe('2026-11');
  });

  it('uses elapsed UTC days for the current incomplete month', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    expect(getElapsedDaysInMonth('2026-12', now)).toBe(10);
    expect(getElapsedDaysInMonth('2026-11', now)).toBe(30);
  });

  it('normalizes an incomplete current month against a full previous month', () => {
    // 10 elapsed days of Dec @ 10/day = 100
    // 30 full days of Nov @ 10/day = 300
    const trend = calculateNormalizedTrend(
      100,
      300,
      '2026-12',
      new Date('2026-12-10T12:00:00.000Z'),
    );

    expect(trend.direction).toBe('flat');
    expect(trend.deltaPercent).toBe(0);
    expect(trend.currentDailyRate).toBe(10);
    expect(trend.previousDailyRate).toBe(10);
  });

  it('detects downward and upward daily rates accurately', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');

    const down = calculateNormalizedTrend(120, 300, '2026-12', now); // 8/day vs 10/day = -20%
    expect(down.direction).toBe('down');
    expect(down.deltaPercent).toBe(-20);

    const up = calculateNormalizedTrend(180, 300, '2026-12', now); // 12/day vs 10/day = +20%
    expect(up.direction).toBe('up');
    expect(up.deltaPercent).toBe(20);
  });

  it('returns no-data when previous month has zero baseline', () => {
    const trend = calculateNormalizedTrend(50, 0, '2026-12', new Date('2026-12-15T00:00:00.000Z'));
    expect(trend.direction).toBe('no-data');
    expect(trend.deltaPercent).toBeNull();
  });
});
