import { describe, expect, it } from 'vitest';
import {
  STATIC_EMISSION_FACTOR_SOURCE,
  STATIC_EMISSION_FACTORS,
  buildStaticEmissionFactorSeed,
  formatUtcMonth,
} from './emission-factors.js';

describe('emission-factors', () => {
  it('formats UTC month as YYYY-MM', () => {
    expect(formatUtcMonth(new Date('2026-12-23T23:59:59.000Z'))).toBe('2026-12');
    expect(formatUtcMonth(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01');
  });

  it('builds unique provisional seed entries for a given month', () => {
    const seed = buildStaticEmissionFactorSeed('2026-12');

    expect(seed).toHaveLength(STATIC_EMISSION_FACTORS.length);
    const countries = new Set(seed.map((factor) => factor.countryCode));
    expect(countries.size).toBe(seed.length);
    expect(countries.has('ES')).toBe(true);
    expect(countries.has('DEFAULT')).toBe(true);

    for (const factor of seed) {
      expect(factor.month).toBe('2026-12');
      expect(factor.status).toBe('provisional');
      expect(factor.source).toBe(STATIC_EMISSION_FACTOR_SOURCE);
      expect(factor.gCo2ePerKwh).toBeGreaterThanOrEqual(0);
      expect(factor.mgRadioactivePerKwh).toBeGreaterThanOrEqual(0);
    }
  });
});
