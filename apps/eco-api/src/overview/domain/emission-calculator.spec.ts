import { describe, expect, it } from 'vitest';
import type { EmissionFactor } from '@eco-metrics/domain';
import {
  aggregateDailyEmissions,
  buildEmissionFactorMap,
  resolveEmissionFactor,
} from './emission-calculator.js';

describe('emission-calculator', () => {
  const factors: EmissionFactor[] = [
    {
      countryCode: 'ES',
      month: '2026-12',
      gCo2ePerKwh: 150,
      mgRadioactivePerKwh: 0.4,
      status: 'final',
      source: 'test-api',
    },
    {
      countryCode: 'FR',
      month: '2026-12',
      gCo2ePerKwh: 50,
      mgRadioactivePerKwh: 1.5,
      status: 'final',
      source: 'test-api',
    },
    {
      countryCode: 'DEFAULT',
      month: '2026-12',
      gCo2ePerKwh: 400,
      mgRadioactivePerKwh: 0.2,
      status: 'provisional',
      source: 'test-default',
    },
  ];

  it('falls back to DB DEFAULT and then static seed when a factor is missing', () => {
    const factorMap = buildEmissionFactorMap(factors);

    expect(resolveEmissionFactor('ES', '2026-12', factorMap).gCo2ePerKwh).toBe(150);
    expect(resolveEmissionFactor('ZZ', '2026-12', factorMap).gCo2ePerKwh).toBe(400);
    expect(resolveEmissionFactor('DE', '2025-01', factorMap).status).toBe('provisional');
  });

  it('aggregates multi-country energy and printing emissions accurately', () => {
    const factorMap = buildEmissionFactorMap(factors);

    const totals = aggregateDailyEmissions(
      [
        {
          clientId: 'demo-tenant-01',
          date: '2026-12-01',
          month: '2026-12',
          kwhByCountry: {
            ES: { cpuKwh: 6, displayKwh: 2, afkKwh: 2 }, // 10 kWh * 150g = 1.5 kgCO2e, 4 mg
            FR: { cpuKwh: 4, displayKwh: 1, afkKwh: 1 }, // 6 kWh * 50g = 0.3 kgCO2e, 9 mg
          },
          printing: {
            bwPages: 100, // 450g = 0.45 kgCO2e
            colorPages: 50, // 350g = 0.35 kgCO2e
            totalPages: 150,
          },
        },
      ],
      factorMap,
    );

    expect(totals.energyKgCo2e).toBeCloseTo(1.8, 4);
    expect(totals.printingKgCo2e).toBeCloseTo(0.8, 4);
    expect(totals.totalKgCo2e).toBeCloseTo(2.6, 4);
    expect(totals.mgRadioactive).toBeCloseTo(13, 4);
    expect(totals.totalKwh).toBeCloseTo(16, 4);
    expect(totals.usesProvisionalFactors).toBe(false);
    expect(Array.from(totals.countries).sort()).toEqual(['ES', 'FR']);
  });
});
