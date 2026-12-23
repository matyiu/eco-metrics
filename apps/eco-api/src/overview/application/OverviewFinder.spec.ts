import { describe, expect, it } from 'vitest';
import type { EmissionFactor } from '@eco-metrics/domain';
import type {
  EmissionFactorReadRepository,
  TenantDailyMetricRecord,
  TenantDailyReadRepository,
} from '../../shared/domain/ports.js';
import { OverviewFinder } from './OverviewFinder.js';

class InMemoryTenantDailyReadRepo implements TenantDailyReadRepository {
  constructor(private readonly records: readonly TenantDailyMetricRecord[]) {}

  async findByMonths(
    clientId: string,
    months: readonly string[],
  ): Promise<readonly TenantDailyMetricRecord[]> {
    const allowed = new Set(months);
    return this.records.filter((r) => r.clientId === clientId && allowed.has(r.month));
  }
}

class InMemoryEmissionFactorReadRepo implements EmissionFactorReadRepository {
  constructor(private readonly factors: readonly EmissionFactor[]) {}

  async findByCountriesAndMonths(
    countryCodes: readonly string[],
    months: readonly string[],
  ): Promise<readonly EmissionFactor[]> {
    const allowedCountries = new Set([...countryCodes, 'DEFAULT']);
    const allowedMonths = new Set(months);
    return this.factors.filter(
      (f) => allowedCountries.has(f.countryCode) && allowedMonths.has(f.month),
    );
  }
}

describe('OverviewFinder', () => {
  const factors: EmissionFactor[] = [
    {
      countryCode: 'ES',
      month: '2026-11',
      gCo2ePerKwh: 150,
      mgRadioactivePerKwh: 0.4,
      status: 'final',
      source: 'test',
    },
    {
      countryCode: 'ES',
      month: '2026-12',
      gCo2ePerKwh: 150,
      mgRadioactivePerKwh: 0.4,
      status: 'final',
      source: 'test',
    },
  ];

  it('computes combined KPIs and normalized trend across months', async () => {
    const dailyRepo = new InMemoryTenantDailyReadRepo([
      {
        clientId: 'demo-tenant-01',
        date: '2026-11-15',
        month: '2026-11',
        kwhByCountry: { ES: { cpuKwh: 180, displayKwh: 60, afkKwh: 60 } }, // 300 kWh -> 45 kgCO2e, 120 mg (30 days)
        printing: { bwPages: 1000, colorPages: 0, totalPages: 1000 }, // 4.5 kgCO2e
      },
      {
        clientId: 'demo-tenant-01',
        date: '2026-12-05',
        month: '2026-12',
        kwhByCountry: { ES: { cpuKwh: 48, displayKwh: 16, afkKwh: 16 } }, // 80 kWh -> 12 kgCO2e, 32 mg (10 elapsed days)
        printing: { bwPages: 200, colorPages: 0, totalPages: 200 }, // 0.9 kgCO2e
      },
    ]);

    const finder = new OverviewFinder(dailyRepo, new InMemoryEmissionFactorReadRepo(factors));
    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      year: '2026',
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(result.kpis.energyKgCo2e.value).toBeCloseTo(12, 4);
    expect(result.kpis.printingKgCo2e.value).toBeCloseTo(0.9, 4);
    expect(result.kpis.totalKgCo2e.value).toBeCloseTo(12.9, 4);
    expect(result.kpis.mgRadioactive.value).toBeCloseTo(32, 4);
    // Dec daily rate: 1.29 kg/day vs Nov daily rate: 1.65 kg/day -> down ~21.82%
    expect(result.kpis.totalKgCo2e.trend.direction).toBe('down');
    expect(result.kpis.totalKgCo2e.trend.deltaPercent).toBeCloseTo(-21.82, 1);
    expect(result.dataFreshness.hasData).toBe(true);
    expect(result.dataFreshness.countries).toEqual(['ES']);
    expect(result.dataFreshness.usesProvisionalFactors).toBe(false);
    expect(result.contextualMessage.tip.tone).toBe('positive');
    expect(result.contextualMessage.equivalence.value).toBeGreaterThan(0);
    expect(result.monthlySeries).toHaveLength(12);
    expect(result.monthlySeries[0]?.month).toBe('2026-01');
    expect(result.monthlySeries[0]?.totalKgCo2e).toBe(0);
    expect(result.monthlySeries[10]?.month).toBe('2026-11');
    expect(result.monthlySeries[10]?.totalKgCo2e).toBeCloseTo(49.5, 4);
    expect(result.monthlySeries[11]?.month).toBe('2026-12');
    expect(result.monthlySeries[11]?.energyKgCo2e).toBeCloseTo(12, 4);
    expect(result.monthlySeries[11]?.printingKgCo2e).toBeCloseTo(0.9, 4);
  });

  it('handles an empty tenant cleanly without errors', async () => {
    const finder = new OverviewFinder(
      new InMemoryTenantDailyReadRepo([]),
      new InMemoryEmissionFactorReadRepo([]),
    );
    const result = await finder.find({
      clientId: 'empty-tenant',
      month: '2026-12',
      year: '2026',
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(result.kpis.totalKgCo2e.value).toBe(0);
    expect(result.kpis.totalKgCo2e.trend.direction).toBe('no-data');
    expect(result.dataFreshness.hasData).toBe(false);
    expect(result.dataFreshness.countries).toEqual([]);
    expect(result.contextualMessage.tip.tone).toBe('neutral');
  });

  it('marks usesProvisionalFactors when falling back to static seed', async () => {
    const finder = new OverviewFinder(
      new InMemoryTenantDailyReadRepo([
        {
          clientId: 'demo-tenant-01',
          date: '2026-12-01',
          month: '2026-12',
          kwhByCountry: { PL: { cpuKwh: 10, displayKwh: 0, afkKwh: 0 } },
        },
      ]),
      new InMemoryEmissionFactorReadRepo([]),
    );

    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      year: '2026',
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(result.kpis.energyKgCo2e.value).toBeCloseTo(6.85, 2); // PL static = 685 gCO2e/kWh
    expect(result.dataFreshness.usesProvisionalFactors).toBe(true);
  });
});
