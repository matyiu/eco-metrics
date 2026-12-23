import { describe, expect, it } from 'vitest';
import type { EmissionFactor } from '@eco-metrics/domain';
import type {
  EmissionFactorReadRepository,
  TenantDailyMetricRecord,
  TenantDailyReadRepository,
} from '../../shared/domain/ports.js';
import type {
  DeviceMonthlyMetricRecord,
  DeviceMonthlyReadRepository,
} from '../domain/ports.js';
import { EnergySummaryFinder } from './EnergySummaryFinder.js';

class InMemoryDailyRepo implements TenantDailyReadRepository {
  constructor(private readonly records: readonly TenantDailyMetricRecord[]) {}
  async findByMonths(clientId: string, months: readonly string[]) {
    const allowed = new Set(months);
    return this.records.filter((r) => r.clientId === clientId && allowed.has(r.month));
  }
}

class InMemoryFactorRepo implements EmissionFactorReadRepository {
  constructor(private readonly factors: readonly EmissionFactor[]) {}
  async findByCountriesAndMonths(countryCodes: readonly string[], months: readonly string[]) {
    const c = new Set([...countryCodes, 'DEFAULT']);
    const m = new Set(months);
    return this.factors.filter((f) => c.has(f.countryCode) && m.has(f.month));
  }
}

class InMemoryDeviceRepo implements DeviceMonthlyReadRepository {
  constructor(private readonly counts: Readonly<Record<string, number>>) {}
  async countByMonth(_clientId: string, month: string) {
    return this.counts[month] ?? 0;
  }
  async findAllByMonth(): Promise<readonly DeviceMonthlyMetricRecord[]> {
    return [];
  }
  async findByDeviceId(): Promise<DeviceMonthlyMetricRecord | null> {
    return null;
  }
}

describe('EnergySummaryFinder', () => {
  const factors: EmissionFactor[] = [
    {
      countryCode: 'FR',
      month: '2026-12',
      gCo2ePerKwh: 50,
      mgRadioactivePerKwh: 1.5,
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

  it('returns multi-country KPIs, avg per device, full dailySeries, and both contextual messages', async () => {
    const finder = new EnergySummaryFinder(
      new InMemoryDailyRepo([
        {
          clientId: 'demo-tenant-01',
          date: '2026-12-02',
          month: '2026-12',
          kwhByCountry: {
            ES: { cpuKwh: 6, displayKwh: 2, afkKwh: 2 }, // 10 kWh -> 1.5 kg, 4 mg
            FR: { cpuKwh: 4, displayKwh: 4, afkKwh: 2 }, // 10 kWh -> 0.5 kg, 15 mg
          },
        },
      ]),
      new InMemoryFactorRepo(factors),
      new InMemoryDeviceRepo({ '2026-12': 4 }),
    );

    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(result.kpis.totalKwh.value).toBeCloseTo(20, 4);
    expect(result.kpis.kgCo2e.value).toBeCloseTo(2.0, 4);
    expect(result.kpis.mgRadioactive.value).toBeCloseTo(19.0, 4);
    expect(result.kpis.avgKwhPerDevice.value).toBeCloseTo(5, 4);
    expect(result.kpis.avgKgCo2ePerDevice.value).toBeCloseTo(0.5, 4);
    expect(result.kpis.avgMgRadioactivePerDevice.value).toBeCloseTo(4.75, 4);
    expect(result.dailySeries).toHaveLength(31);
    expect(result.dailySeries[1]?.date).toBe('2026-12-02');
    expect(result.dailySeries[1]?.kgCo2e).toBeCloseTo(2.0, 4);
    expect(result.dailySeries[1]?.mgRadioactive).toBeCloseTo(19.0, 4);
    expect(result.contextualMessage.co2.equivalence.value).toBeGreaterThan(0);
    expect(result.contextualMessage.radioactive.equivalence.unit).toBe('mg');
    expect(result.dataFreshness.countries).toEqual(['ES', 'FR']);
    expect(result.dataFreshness.usesProvisionalFactors).toBe(false);
  });

  it('handles empty tenant and zero devices safely', async () => {
    const finder = new EnergySummaryFinder(
      new InMemoryDailyRepo([]),
      new InMemoryFactorRepo([]),
      new InMemoryDeviceRepo({}),
    );

    const result = await finder.find({
      clientId: 'empty',
      month: '2026-02',
      now: new Date('2026-02-10T00:00:00.000Z'),
    });

    expect(result.dataFreshness.hasData).toBe(false);
    expect(result.kpis.avgKwhPerDevice.value).toBe(0);
    expect(result.dailySeries).toHaveLength(28);
  });
});
