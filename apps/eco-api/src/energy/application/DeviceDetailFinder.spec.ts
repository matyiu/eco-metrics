import { NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { EmissionFactor } from '@eco-metrics/domain';
import type {
  PrinterMonthlyMetricRecord,
  PrinterMonthlyReadRepository,
} from '../../printing/domain/ports.js';
import type { EmissionFactorReadRepository } from '../../shared/domain/ports.js';
import type {
  DeviceMonthlyMetricRecord,
  DeviceMonthlyReadRepository,
} from '../domain/ports.js';
import { DeviceDetailFinder } from './DeviceDetailFinder.js';

class InMemoryDeviceRepo implements DeviceMonthlyReadRepository {
  constructor(private readonly docs: readonly DeviceMonthlyMetricRecord[]) {}
  async countByMonth() {
    return this.docs.length;
  }
  async findAllByMonth() {
    return this.docs;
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

class InMemoryPrinterRepo implements PrinterMonthlyReadRepository {
  constructor(private readonly docs: readonly PrinterMonthlyMetricRecord[]) {}
  async findTopByMonth() {
    return { items: [], total: 0 };
  }
  async findByLastUser(clientId: string, month: string, lastUser: string) {
    return this.docs.filter(
      (d) => d.clientId === clientId && d.month === month && d.lastUser === lastUser,
    );
  }
}

describe('DeviceDetailFinder', () => {
  it('returns multi-country breakdown, factor statuses, displays, and associated printers', async () => {
    const finder = new DeviceDetailFinder(
      new InMemoryDeviceRepo([
        {
          clientId: 'demo-tenant-01',
          month: '2026-12',
          deviceId: 'dev-0042',
          deviceName: 'LT-MAD-0042',
          lastUser: 'jvalle',
          activeSeconds: 36000, // 10 h
          afkSeconds: 7200, // 2 h
          displays: [{ model: 'Dell P2422H', inches: 23.8, powerWatts: 15 }],
          byCountry: {
            ES: { cpuKwh: 4, displayKwh: 1, afkKwh: 1 }, // 6 kWh
            FR: { cpuKwh: 2, displayKwh: 1, afkKwh: 1 }, // 4 kWh
          },
        },
      ]),
      new InMemoryFactorRepo([
        {
          countryCode: 'ES',
          month: '2026-12',
          gCo2ePerKwh: 150,
          mgRadioactivePerKwh: 0.4,
          status: 'final',
          source: 'ember',
        },
      ]),
      new InMemoryPrinterRepo([
        {
          clientId: 'demo-tenant-01',
          month: '2026-12',
          printerNameNormalized: 'hp-floor-2',
          printerName: 'HP Floor 2',
          lastUser: 'jvalle',
          bwPages: 100,
          colorPages: 10,
          totalPages: 110,
        },
      ]),
    );

    const detail = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      deviceId: 'dev-0042',
    });

    expect(detail.deviceName).toBe('LT-MAD-0042');
    expect(detail.activeHours).toBe(10);
    expect(detail.afkHours).toBe(2);
    expect(detail.displays).toHaveLength(1);
    expect(detail.byCountry).toHaveLength(2);
    expect(detail.byCountry.find((c) => c.countryCode === 'ES')?.factor.status).toBe('final');
    expect(detail.byCountry.find((c) => c.countryCode === 'FR')?.factor.status).toBe('provisional');
    expect(detail.usesProvisionalFactors).toBe(true);
    expect(detail.totals.totalKwh).toBeCloseTo(10, 4);
    expect(detail.byComponent.cpu.kwh).toBeCloseTo(6, 4);
    expect(detail.associatedPrinters).toHaveLength(1);
    expect(detail.associatedPrinters[0]?.printerName).toBe('HP Floor 2');
  });

  it('throws NotFoundException for unknown device', async () => {
    const finder = new DeviceDetailFinder(
      new InMemoryDeviceRepo([]),
      new InMemoryFactorRepo([]),
      new InMemoryPrinterRepo([]),
    );

    await expect(
      finder.find({ clientId: 'demo-tenant-01', month: '2026-12', deviceId: 'missing' }),
    ).rejects.toThrow(NotFoundException);
  });
});
