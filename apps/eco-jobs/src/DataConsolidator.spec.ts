import type {
  DeviceMonthlyConsolidationDelta,
  EmissionFactor,
  HotStoreFlushPort,
  PrimaryDbPort,
  PrinterMonthlyConsolidationDelta,
  TenantDailyConsolidationDelta,
  UserPrintMonthlyConsolidationDelta,
} from '@eco-metrics/domain';
import { describe, expect, it, vi } from 'vitest';
import { DataConsolidator } from './DataConsolidator.js';

class InMemoryHotStoreFlush implements HotStoreFlushPort {
  readonly hashes = new Map<string, Record<string, string>>();
  readonly renamed: Array<{ from: string; to: string }> = [];
  readonly deleted: string[] = [];
  missingOnRename = new Set<string>();

  async scanKeys(pattern: string): Promise<readonly string[]> {
    const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
    return [...this.hashes.keys()].filter((key) => key.startsWith(prefix));
  }

  async renameToFlushing(key: string, jobId: string): Promise<string | null> {
    if (this.missingOnRename.has(key)) {
      return null;
    }
    const value = this.hashes.get(key);
    if (!value) {
      return null;
    }
    const target = `${key}:flushing:${jobId}`;
    this.hashes.delete(key);
    this.hashes.set(target, value);
    this.renamed.push({ from: key, to: target });
    return target;
  }

  async readHash(key: string): Promise<Record<string, string>> {
    return { ...(this.hashes.get(key) ?? {}) };
  }

  async deleteKey(key: string): Promise<void> {
    this.hashes.delete(key);
    this.deleted.push(key);
  }

  async close(): Promise<void> {}
}

class InMemoryPrimaryDb implements PrimaryDbPort {
  readonly devices: DeviceMonthlyConsolidationDelta[] = [];
  readonly daily: TenantDailyConsolidationDelta[] = [];
  readonly printers: PrinterMonthlyConsolidationDelta[] = [];
  readonly userPrints: UserPrintMonthlyConsolidationDelta[] = [];
  failOnDeviceId: string | null = null;

  async ensureIndexes(): Promise<void> {}
  async seedEmissionFactors(_factors: readonly EmissionFactor[]): Promise<void> {}
  async upsertEmissionFactors(_factors: readonly EmissionFactor[]) {
    return { upserted: 0, skippedFinal: 0 };
  }
  async finalizeEmissionFactorsForMonth(_month: string): Promise<number> {
    return 0;
  }

  async applyDeviceMonthlyDelta(delta: DeviceMonthlyConsolidationDelta): Promise<void> {
    if (this.failOnDeviceId && delta.deviceId === this.failOnDeviceId) {
      throw new Error('Mongo write failed');
    }
    this.devices.push(delta);
  }

  async applyTenantDailyDelta(delta: TenantDailyConsolidationDelta): Promise<void> {
    this.daily.push(delta);
  }

  async applyPrinterMonthlyDelta(delta: PrinterMonthlyConsolidationDelta): Promise<void> {
    this.printers.push(delta);
  }

  async applyUserPrintMonthlyDelta(delta: UserPrintMonthlyConsolidationDelta): Promise<void> {
    this.userPrints.push(delta);
  }

  async close(): Promise<void> {}
}

describe('DataConsolidator', () => {
  const silentLogger = { warn: vi.fn(), error: vi.fn() };

  it('flushes all four eco:* Hash types via RENAME -> apply -> DEL and skips unknown keys like streams', async () => {
    const hotStore = new InMemoryHotStoreFlush();
    const primaryDb = new InMemoryPrimaryDb();

    hotStore.hashes.set('eco:telemetry:events', { ignored: 'stream' });
    hotStore.hashes.set('eco:devices:demo:2026-12:dev:01', {
      deviceName: 'LT-MAD-01',
      lastUser: 'jvalle',
      displaysJson: JSON.stringify([{ model: 'Dell P2422H', inches: 23.8, powerWatts: 15 }]),
      activeSec: '240',
      afkSec: '60',
      'cpuKwh:ES': '0.002',
      'displayKwh:ES': '0.001',
      'afkKwh:ES': '0.0005',
      'cpuKwh:FR': '0.003',
    });
    hotStore.hashes.set('eco:daily:demo:2026-12-22', {
      'cpuKwh:ES': '0.005',
      'displayKwh:ES': '0.001',
      'afkKwh:ES': '0.0005',
      colorPages: '2',
      bwPages: '10',
    });
    hotStore.hashes.set('eco:printers:demo:2026-12:hp-laserjet', {
      printerName: 'HP LaserJet',
      lastUser: 'jvalle',
      colorPages: '2',
      bwPages: '10',
    });
    hotStore.hashes.set('eco:user_prints:demo:2026-12:jvalle', {
      colorPages: '2',
      bwPages: '10',
    });

    const consolidator = new DataConsolidator(hotStore, primaryDb, {
      logger: silentLogger,
      createJobId: () => 'job-1',
    });

    const result = await consolidator.consolidate();

    expect(result).toEqual({
      jobId: 'job-1',
      scanned: 5,
      flushed: 4,
      retried: 0,
      skippedMissing: 0,
      skippedUnknown: 1,
      failed: 0,
    });

    expect(hotStore.hashes.has('eco:telemetry:events')).toBe(true);
    expect(hotStore.hashes.size).toBe(1);
    expect(primaryDb.devices).toEqual([
      {
        clientId: 'demo',
        month: '2026-12',
        deviceId: 'dev:01',
        deviceName: 'LT-MAD-01',
        lastUser: 'jvalle',
        displays: [{ model: 'Dell P2422H', inches: 23.8, powerWatts: 15 }],
        activeSeconds: 240,
        afkSeconds: 60,
        byCountry: {
          ES: { cpuKwh: 0.002, displayKwh: 0.001, afkKwh: 0.0005 },
          FR: { cpuKwh: 0.003, displayKwh: 0, afkKwh: 0 },
        },
      },
    ]);
    expect(primaryDb.daily).toEqual([
      {
        clientId: 'demo',
        date: '2026-12-22',
        month: '2026-12',
        kwhByCountry: {
          ES: { cpuKwh: 0.005, displayKwh: 0.001, afkKwh: 0.0005 },
        },
        colorPages: 2,
        bwPages: 10,
      },
    ]);
    expect(primaryDb.printers).toEqual([
      {
        clientId: 'demo',
        month: '2026-12',
        printerNameNormalized: 'hp-laserjet',
        printerName: 'HP LaserJet',
        lastUser: 'jvalle',
        colorPages: 2,
        bwPages: 10,
      },
    ]);
    expect(primaryDb.userPrints).toEqual([
      {
        clientId: 'demo',
        month: '2026-12',
        deviceUser: 'jvalle',
        colorPages: 2,
        bwPages: 10,
      },
    ]);
  });

  it('keeps flushing key on PrimaryDB failure and retries it on the next run', async () => {
    const hotStore = new InMemoryHotStoreFlush();
    const primaryDb = new InMemoryPrimaryDb();

    hotStore.hashes.set('eco:devices:demo:2026-12:dev-fail', {
      deviceName: 'LT-FAIL',
      displaysJson: '{invalid-json',
      activeSec: '120',
      'cpuKwh:ES': '0.01',
    });

    primaryDb.failOnDeviceId = 'dev-fail';

    const consolidator = new DataConsolidator(hotStore, primaryDb, {
      logger: silentLogger,
      createJobId: () => 'job-fail',
    });

    const firstRun = await consolidator.consolidate();
    expect(firstRun.failed).toBe(1);
    expect(firstRun.flushed).toBe(0);
    expect(hotStore.hashes.has('eco:devices:demo:2026-12:dev-fail:flushing:job-fail')).toBe(true);
    expect(hotStore.deleted).toEqual([]);

    primaryDb.failOnDeviceId = null;
    const secondRun = await consolidator.consolidate();
    expect(secondRun.failed).toBe(0);
    expect(secondRun.flushed).toBe(1);
    expect(secondRun.retried).toBe(1);
    expect(hotStore.hashes.size).toBe(0);
    expect(primaryDb.devices[0]?.displays).toEqual([]);
  });

  it('skips keys that disappear before RENAME without failing', async () => {
    const hotStore = new InMemoryHotStoreFlush();
    const primaryDb = new InMemoryPrimaryDb();

    const key = 'eco:user_prints:demo:2026-12:jvalle';
    hotStore.hashes.set(key, { colorPages: '1' });
    hotStore.missingOnRename.add(key);

    const consolidator = new DataConsolidator(hotStore, primaryDb, { logger: silentLogger });
    const result = await consolidator.consolidate();

    expect(result.skippedMissing).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.flushed).toBe(0);
  });
});
