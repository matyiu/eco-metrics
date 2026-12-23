import { describe, expect, it } from 'vitest';
import type { EmissionFactor } from '@eco-metrics/domain';
import type { EmissionFactorReadRepository } from '../../shared/domain/ports.js';
import type {
  DeviceMonthlyMetricRecord,
  DeviceMonthlyReadRepository,
} from '../domain/ports.js';
import { EnergyRankingsFinder } from './EnergyRankingsFinder.js';

class InMemoryDeviceRepo implements DeviceMonthlyReadRepository {
  constructor(private readonly docs: readonly DeviceMonthlyMetricRecord[]) {}
  async countByMonth(clientId: string, month: string) {
    return this.docs.filter((d) => d.clientId === clientId && d.month === month).length;
  }
  async findAllByMonth(clientId: string, month: string) {
    return this.docs.filter((d) => d.clientId === clientId && d.month === month);
  }
  async findByDeviceId(clientId: string, month: string, deviceId: string) {
    return (
      this.docs.find((d) => d.clientId === clientId && d.month === month && d.deviceId === deviceId) ??
      null
    );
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

describe('EnergyRankingsFinder', () => {
  const factors: EmissionFactor[] = [
    { countryCode: 'FR', month: '2026-12', gCo2ePerKwh: 50, mgRadioactivePerKwh: 1.5, status: 'final', source: 'test' },
    { countryCode: 'PL', month: '2026-12', gCo2ePerKwh: 700, mgRadioactivePerKwh: 0.0, status: 'final', source: 'test' },
  ];

  it('reorders multi-country devices accurately when switching between co2 and radioactive', async () => {
    const devices: DeviceMonthlyMetricRecord[] = [
      {
        clientId: 'demo-tenant-01',
        month: '2026-12',
        deviceId: 'dev-fr',
        deviceName: 'Paris Laptop',
        lastUser: 'claire',
        activeSeconds: 36000, // 10 h
        afkSeconds: 7200, // 2 h
        displays: [],
        byCountry: { FR: { cpuKwh: 5, displayKwh: 3, afkKwh: 2 } }, // 10 kWh -> 0.5 kg, 15 mg
      },
      {
        clientId: 'demo-tenant-01',
        month: '2026-12',
        deviceId: 'dev-pl',
        deviceName: 'Warsaw Laptop',
        lastUser: 'marek',
        activeSeconds: 18000, // 5 h
        afkSeconds: 14400, // 4 h
        displays: [],
        byCountry: { PL: { cpuKwh: 4, displayKwh: 2, afkKwh: 4 } }, // 10 kWh -> 7.0 kg, 0 mg
      },
    ];

    const finder = new EnergyRankingsFinder(
      new InMemoryDeviceRepo(devices),
      new InMemoryFactorRepo(factors),
    );

    const byCo2 = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      sortBy: 'co2',
      page: 1,
      limit: 10,
    });
    expect(byCo2.items[0]?.deviceId).toBe('dev-pl');
    expect(byCo2.items[0]?.kgCo2e).toBeCloseTo(7.0, 4);

    const byRad = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      sortBy: 'radioactive',
      page: 1,
      limit: 10,
    });
    expect(byRad.items[0]?.deviceId).toBe('dev-fr');
    expect(byRad.items[0]?.mgRadioactive).toBeCloseTo(15.0, 4);

    const byActiveHours = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      sortBy: 'activeHours',
      page: 1,
      limit: 10,
    });
    expect(byActiveHours.items[0]?.deviceId).toBe('dev-fr');
    expect(byActiveHours.items[0]?.activeHours).toBe(10);

    const byAfkHours = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      sortBy: 'afkHours',
      page: 1,
      limit: 10,
    });
    expect(byAfkHours.items[0]?.deviceId).toBe('dev-pl');
    expect(byAfkHours.items[0]?.afkHours).toBe(4);
  });

  it('caps total at 100 items', async () => {
    const devices: DeviceMonthlyMetricRecord[] = Array.from({ length: 120 }, (_, i) => ({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      deviceId: `dev-${String(i).padStart(3, '0')}`,
      deviceName: `Device ${i}`,
      lastUser: `user-${i}`,
      activeSeconds: i * 3600,
      afkSeconds: 0,
      displays: [],
      byCountry: { PL: { cpuKwh: i, displayKwh: 0, afkKwh: 0 } },
    }));

    const finder = new EnergyRankingsFinder(
      new InMemoryDeviceRepo(devices),
      new InMemoryFactorRepo(factors),
    );

    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      sortBy: 'co2',
      page: 1,
      limit: 10,
    });

    expect(result.pagination.total).toBe(100);
    expect(result.items).toHaveLength(10);
    expect(result.items[0]?.deviceId).toBe('dev-119');
  });
});
