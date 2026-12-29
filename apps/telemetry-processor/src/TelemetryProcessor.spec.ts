import {
  DEFAULT_CPU_AVG_WATTS,
  estimateDisplayWatts,
  type EventStreamMessage,
  type EventStreamPort,
  type EventStreamReadOptions,
  type HotStoreBatchUpdate,
  type HotStorePort,
  type TelemetryEvent,
} from '@eco-metrics/domain';
import { describe, expect, it, vi } from 'vitest';
import { MockGeoIpProvider } from './geoip/MockGeoIpProvider.js';
import { TelemetryProcessor } from './TelemetryProcessor.js';
import { TelemetryProcessorMetrics } from './TelemetryProcessorMetrics.js';

class InMemoryEventStream implements EventStreamPort {
  readonly acknowledgedGroups: { group: string; ids: string[] }[] = [];
  readonly callOrder: string[] = [];
  private readonly queue: EventStreamMessage<TelemetryEvent>[];

  constructor(messages: EventStreamMessage<TelemetryEvent>[] = []) {
    this.queue = [...messages];
  }

  async publish(event: TelemetryEvent): Promise<string> {
    const id = `${this.queue.length + 1}-0`;
    this.queue.push({ id, payload: event });
    return id;
  }

  async readGroup(options: EventStreamReadOptions): Promise<EventStreamMessage<TelemetryEvent>[]> {
    this.callOrder.push('readGroup');
    return this.queue.splice(0, options.count);
  }

  async acknowledge(group: string, messageIds: readonly string[]): Promise<number> {
    this.callOrder.push('acknowledge');
    this.acknowledgedGroups.push({ group, ids: [...messageIds] });
    return messageIds.length;
  }

  async close(): Promise<void> {}
}

class InMemoryHotStore implements HotStorePort {
  readonly existingDedupeKeys = new Set<string>();
  readonly appliedBatches: HotStoreBatchUpdate[] = [];
  readonly mgetCalls: string[][] = [];
  shouldFailApply = false;
  callOrder: string[];

  constructor(callOrder: string[] = []) {
    this.callOrder = callOrder;
  }

  async getExistingDedupeKeys(keys: readonly string[]): Promise<ReadonlySet<string>> {
    this.callOrder.push('getExistingDedupeKeys');
    this.mgetCalls.push([...keys]);
    const found = new Set<string>();
    for (const key of keys) {
      if (this.existingDedupeKeys.has(key)) {
        found.add(key);
      }
    }
    return found;
  }

  async applyBatch(batch: HotStoreBatchUpdate): Promise<void> {
    this.callOrder.push('applyBatch');
    if (this.shouldFailApply) {
      throw new Error('Redis MULTI/EXEC failure');
    }
    this.appliedBatches.push(batch);
    for (const key of batch.dedupeKeys) {
      this.existingDedupeKeys.add(key);
    }
  }

  async close(): Promise<void> {}
}

function makeEvent(overrides: Partial<TelemetryEvent> = {}): TelemetryEvent {
  return {
    schemaVersion: '1.0',
    eventTime: new Date('2026-12-22T14:55:00.000Z'),
    clientId: 'demo-tenant-01',
    device: { id: 'dev-0001', name: 'LT-MAD-0001', user: 'jvalle' },
    locationSignals: {
      publicIp: '185.22.14.9', // ES
      timezone: 'Europe/Madrid',
      locale: 'es-ES',
    },
    activity: { intervalSeconds: 300, activeSeconds: 240, afkSeconds: 60 },
    hardware: {
      cpu: { model: 'i7', powerWatts: { min: 10, avg: 24, max: 45 } },
      displays: [{ model: 'Dell P2422H', inches: 23.8, powerWatts: 15 }],
    },
    printing: [],
    ...overrides,
  };
}

describe('TelemetryProcessor', () => {
  it('pre-aggregates a batch across devices, daily, printers, and user_prints and acks after atomic write', async () => {
    const eventStream = new InMemoryEventStream([
      {
        id: '1-0',
        payload: makeEvent({
          eventTime: new Date('2026-12-22T14:55:00.000Z'),
          printing: [{ printerName: 'HP LaserJet Pro - Planta 2', colorPages: 2, bwPages: 10 }],
        }),
      },
      {
        id: '2-0',
        payload: makeEvent({
          eventTime: new Date('2026-12-22T15:00:00.000Z'),
          printing: [{ printerName: 'HP LaserJet Pro - Planta 2', colorPages: 1, bwPages: 5 }],
        }),
      },
    ]);
    const hotStore = new InMemoryHotStore(eventStream.callOrder);
    const metrics = new TelemetryProcessorMetrics();
    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp: new MockGeoIpProvider(),
      metrics,
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeTtlSeconds: 7200,
    });

    const result = await processor.process();

    expect(result).toEqual({
      received: 2,
      processed: 2,
      deduplicated: 0,
      acknowledged: 2,
      vpnMismatches: 0,
    });

    // Exactly 1 MGET, 1 atomic applyBatch, and ack strictly AFTER applyBatch
    expect(eventStream.callOrder).toEqual([
      'readGroup',
      'getExistingDedupeKeys',
      'applyBatch',
      'acknowledge',
    ]);
    expect(hotStore.mgetCalls).toEqual([
      ['dedupe:dev-0001:202612221455', 'dedupe:dev-0001:202612221500'],
    ]);
    expect(hotStore.appliedBatches).toHaveLength(1);

    const batch = hotStore.appliedBatches[0]!;
    expect(batch.dedupeTtlSeconds).toBe(7200);
    expect(batch.dedupeKeys).toEqual([
      'dedupe:dev-0001:202612221455',
      'dedupe:dev-0001:202612221500',
    ]);

    expect(batch.devices).toHaveLength(1);
    expect(batch.devices[0]!.activeSec).toBe(480);
    expect(batch.devices[0]!.afkSec).toBe(120);
    expect(batch.devices[0]!.byCountry['ES']?.cpuKwh).toBeCloseTo(((24 * 300) / 3600 / 1000) * 2, 10);
    expect(batch.devices[0]!.byCountry['ES']?.displayKwh).toBeCloseTo(
      ((15 * 300) / 3600 / 1000) * 2,
      10,
    );

    expect(batch.daily).toHaveLength(1);
    expect(batch.daily[0]!.date).toBe('2026-12-22');
    expect(batch.daily[0]!.colorPages).toBe(3);
    expect(batch.daily[0]!.bwPages).toBe(15);

    expect(batch.printers).toHaveLength(1);
    expect(batch.printers[0]!.printerNorm).toBe('hp-laserjet-pro-planta-2');
    expect(batch.printers[0]!.colorPages).toBe(3);
    expect(batch.printers[0]!.bwPages).toBe(15);

    expect(batch.userPrints).toHaveLength(1);
    expect(batch.userPrints[0]!.deviceUser).toBe('jvalle');
    expect(batch.userPrints[0]!.colorPages).toBe(3);
    expect(batch.userPrints[0]!.bwPages).toBe(15);

    expect(metrics.snapshot()).toEqual({
      batchesProcessed: 1,
      eventsReceived: 2,
      eventsProcessed: 2,
      eventsDeduplicated: 0,
      vpnMismatchesDetected: 0,
      errors: 0,
    });
  });

  it('deduplicates keys already in HotStore and duplicates within the same batch, acknowledging all IDs', async () => {
    const eventStream = new InMemoryEventStream([
      {
        id: '1-0',
        payload: makeEvent({ eventTime: new Date('2026-12-22T14:55:00.000Z') }), // already in HotStore
      },
      {
        id: '2-0',
        payload: makeEvent({ eventTime: new Date('2026-12-22T15:00:00.000Z') }), // new
      },
      {
        id: '3-0',
        payload: makeEvent({ eventTime: new Date('2026-12-22T15:02:00.000Z') }), // same 5-min window as 2-0
      },
    ]);
    const hotStore = new InMemoryHotStore();
    hotStore.existingDedupeKeys.add('dedupe:dev-0001:202612221455');

    const metrics = new TelemetryProcessorMetrics();
    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp: new MockGeoIpProvider(),
      metrics,
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeTtlSeconds: 3600,
    });

    const result = await processor.process();

    expect(result).toEqual({
      received: 3,
      processed: 1,
      deduplicated: 2,
      acknowledged: 3,
      vpnMismatches: 0,
    });
    expect(hotStore.appliedBatches[0]!.dedupeKeys).toEqual(['dedupe:dev-0001:202612221500']);
    expect(eventStream.acknowledgedGroups).toEqual([
      { group: 'telemetry-processors', ids: ['1-0', '2-0', '3-0'] },
    ]);
  });

  it('skips applyBatch when every event in the batch is a duplicate but still acknowledges', async () => {
    const eventStream = new InMemoryEventStream([
      { id: '1-0', payload: makeEvent() },
    ]);
    const hotStore = new InMemoryHotStore();
    hotStore.existingDedupeKeys.add('dedupe:dev-0001:202612221455');

    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp: new MockGeoIpProvider(),
      metrics: new TelemetryProcessorMetrics(),
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeTtlSeconds: 3600,
    });

    const result = await processor.process();
    expect(result.processed).toBe(0);
    expect(result.deduplicated).toBe(1);
    expect(result.acknowledged).toBe(1);
    expect(hotStore.appliedBatches).toHaveLength(0);
  });

  it('does NOT acknowledge messages when HotStore.applyBatch throws', async () => {
    const eventStream = new InMemoryEventStream([
      { id: '1-0', payload: makeEvent() },
    ]);
    const hotStore = new InMemoryHotStore();
    hotStore.shouldFailApply = true;

    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp: new MockGeoIpProvider(),
      metrics: new TelemetryProcessorMetrics(),
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeTtlSeconds: 3600,
    });

    await expect(processor.process()).rejects.toThrow('Redis MULTI/EXEC failure');
    expect(eventStream.acknowledgedGroups).toHaveLength(0);
  });

  it('applies anti-VPN heuristic, CPU/display fallbacks, and tenant default country ES', async () => {
    const geoIp = new MockGeoIpProvider();
    const lookupSpy = vi.spyOn(geoIp, 'lookupCountry');

    const eventStream = new InMemoryEventStream([
      {
        id: '1-0',
        payload: makeEvent({
          device: { id: 'dev-vpn', name: 'LT-WAW-0002', user: 'piotr' },
          locationSignals: {
            publicIp: '91.64.20.15', // DE (VPN exit node)
            timezone: 'Europe/Warsaw', // PL (real country)
            locale: 'pl-PL',
          },
          hardware: {
            cpu: { model: 'i5', powerWatts: null }, // fallback 20W
            displays: [{ model: 'HP E27 G5', inches: 27, powerWatts: null }], // fallback 24W
          },
        }),
      },
      {
        id: '2-0',
        payload: makeEvent({
          device: { id: 'dev-no-loc', name: 'LT-MAD-0003', user: 'ana' },
          locationSignals: undefined,
        }),
      },
    ]);
    const hotStore = new InMemoryHotStore();
    const metrics = new TelemetryProcessorMetrics();
    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp,
      metrics,
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeTtlSeconds: 7200,
    });

    const result = await processor.process();
    expect(result.vpnMismatches).toBe(1);
    expect(lookupSpy).toHaveBeenCalledTimes(1);

    const batch = hotStore.appliedBatches[0]!;
    const vpnDevice = batch.devices.find((d) => d.deviceId === 'dev-vpn')!;
    const expectedCpu = (DEFAULT_CPU_AVG_WATTS * (300 / 3600)) / 1000;
    const expectedDisplay = (estimateDisplayWatts(27) * (300 / 3600)) / 1000;

    expect(vpnDevice.byCountry['PL']).toBeDefined();
    expect(vpnDevice.byCountry['DE']).toBeUndefined();
    expect(vpnDevice.byCountry['PL']?.cpuKwh).toBeCloseTo(expectedCpu, 10);
    expect(vpnDevice.byCountry['PL']?.displayKwh).toBeCloseTo(expectedDisplay, 10);

    const noLocDevice = batch.devices.find((d) => d.deviceId === 'dev-no-loc')!;
    expect(noLocDevice.byCountry['ES']).toBeDefined();
  });

  it('processes and sums consecutive 30s events when dedupeWindowSeconds is 30', async () => {
    const eventStream = new InMemoryEventStream([
      {
        id: '1-0',
        payload: makeEvent({
          eventTime: new Date('2026-12-22T14:55:05.000Z'),
          activity: { intervalSeconds: 30, activeSeconds: 20, afkSeconds: 10 },
          printing: [],
        }),
      },
      {
        id: '2-0',
        payload: makeEvent({
          eventTime: new Date('2026-12-22T14:55:35.000Z'),
          activity: { intervalSeconds: 30, activeSeconds: 25, afkSeconds: 5 },
          printing: [],
        }),
      },
    ]);
    const hotStore = new InMemoryHotStore();
    const metrics = new TelemetryProcessorMetrics();
    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp: new MockGeoIpProvider(),
      metrics,
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeWindowSeconds: 30,
      dedupeTtlSeconds: 7200,
    });

    const result = await processor.process();
    expect(result.processed).toBe(2);
    expect(result.deduplicated).toBe(0);

    const batch = hotStore.appliedBatches[0]!;
    expect(batch.dedupeKeys).toEqual([
      'dedupe:dev-0001:20261222145500',
      'dedupe:dev-0001:20261222145530',
    ]);
    expect(batch.devices[0]!.activeSec).toBe(45);
    expect(batch.devices[0]!.afkSec).toBe(15);
  });

  it('falls back to timezone/locale or default country when GeoIpPort returns null', async () => {
    const eventStream = new InMemoryEventStream([
      {
        id: '1-0',
        payload: makeEvent({
          device: { id: 'dev-priv', name: 'LT-PAR-0004', user: 'claire' },
          locationSignals: {
            publicIp: '192.168.1.50', // private IP -> GeoIP returns null
            timezone: 'Europe/Paris',
            locale: 'fr-FR',
          },
        }),
      },
      {
        id: '2-0',
        payload: makeEvent({
          device: { id: 'dev-miss', name: 'LT-MAD-0005', user: 'luis' },
          locationSignals: {
            publicIp: '203.0.113.10', // unknown IP -> GeoIP returns null
            timezone: null,
            locale: null,
          },
        }),
      },
    ]);
    const hotStore = new InMemoryHotStore();
    const processor = new TelemetryProcessor({
      eventStream,
      hotStore,
      geoIp: { lookupCountry: vi.fn(async () => null) },
      metrics: new TelemetryProcessorMetrics(),
      group: 'telemetry-processors',
      consumer: 'processor-1',
      batchSize: 100,
      dedupeTtlSeconds: 7200,
    });

    const result = await processor.process();
    expect(result.processed).toBe(2);
    expect(result.vpnMismatches).toBe(0);

    const batch = hotStore.appliedBatches[0]!;
    expect(batch.devices.find((d) => d.deviceId === 'dev-priv')!.byCountry['FR']).toBeDefined();
    expect(batch.devices.find((d) => d.deviceId === 'dev-miss')!.byCountry['ES']).toBeDefined();
  });
});
