import {
  formatFiveMinuteWindow,
  type EventStreamMessage,
  type EventStreamPort,
  type EventStreamReadOptions,
  type IngestionCachePort,
  type RateLimitResult,
  type TelemetryEvent,
  type TelemetryEventInput,
} from '@eco-metrics/domain';
import { describe, expect, it, vi } from 'vitest';
import { IngestionGateway } from './IngestionGateway.js';
import { IngestionMetrics } from './IngestionMetrics.js';
import { buildServer } from './server.js';

class InMemoryIngestionCache implements IngestionCachePort {
  private readonly counts = new Map<string, number>();
  private readonly dedupeKeys = new Map<string, { value: string; ttlSeconds: number }>();

  constructor(private readonly maxPerDevice: number) {}

  async consumeRateLimit(deviceId: string): Promise<RateLimitResult> {
    const used = this.counts.get(deviceId) ?? 0;
    if (used >= this.maxPerDevice) {
      return { allowed: false, remaining: 0, retryAfterSeconds: 30 };
    }
    const next = used + 1;
    this.counts.set(deviceId, next);
    return { allowed: true, remaining: this.maxPerDevice - next };
  }

  async isDuplicate(deviceId: string, windowKey: string): Promise<boolean> {
    return this.dedupeKeys.has(`dedupe:${deviceId}:${windowKey}`);
  }

  async markProcessed(deviceId: string, windowKey: string, ttlSeconds: number): Promise<void> {
    this.dedupeKeys.set(`dedupe:${deviceId}:${windowKey}`, { value: '1', ttlSeconds });
  }

  async close(): Promise<void> {}

  getDedupeEntry(deviceId: string, windowKey: string) {
    return this.dedupeKeys.get(`dedupe:${deviceId}:${windowKey}`);
  }
}

class InMemoryEventStream implements EventStreamPort {
  readonly published: TelemetryEvent[] = [];
  shouldThrow = false;

  async publish(event: TelemetryEvent): Promise<string> {
    if (this.shouldThrow) {
      throw new Error('simulated stream failure');
    }
    this.published.push(event);
    return `${Date.now()}-${this.published.length}`;
  }

  async readGroup(_options: EventStreamReadOptions): Promise<EventStreamMessage<TelemetryEvent>[]> {
    return [];
  }

  async acknowledge(_group: string, _messageIds: readonly string[]): Promise<number> {
    return 0;
  }

  async close(): Promise<void> {}
}

function makeEvent(overrides: Partial<TelemetryEventInput> = {}): TelemetryEventInput {
  return {
    schemaVersion: '1.0',
    eventTime: '2026-12-23T14:57:30.000Z',
    clientId: 'demo-tenant-01',
    device: {
      id: 'dev-0042',
      name: 'LT-MAD-0042',
      user: 'jvalle',
    },
    locationSignals: {
      publicIp: '185.22.14.9',
      timezone: 'Europe/Madrid',
      locale: 'es-ES',
    },
    printing: [],
    ...overrides,
  };
}

function createHarness(maxPerDevice = 12) {
  const cache = new InMemoryIngestionCache(maxPerDevice);
  const eventStream = new InMemoryEventStream();
  const metrics = new IngestionMetrics();
  const warn = vi.fn();
  const gateway = new IngestionGateway({
    cache,
    eventStream,
    metrics,
    dedupeTtlSeconds: 7200,
    logger: { warn },
  });
  return { cache, eventStream, metrics, warn, gateway };
}

describe('formatFiveMinuteWindow', () => {
  it('floors UTC Date timestamps to 5-minute YYYYMMDDHHmm buckets', () => {
    expect(formatFiveMinuteWindow(new Date('2026-12-23T14:57:30.000Z'))).toBe('202612231455');
    expect(formatFiveMinuteWindow(new Date('2026-12-23T00:04:59.999Z'))).toBe('202612230000');
    expect(formatFiveMinuteWindow(new Date('2026-12-23T09:10:00.000Z'))).toBe('202612230910');
  });
});

describe('IngestionGateway', () => {
  it('validates, publishes to EventStream, and marks dedupe key after publish', async () => {
    const { cache, eventStream, metrics, gateway } = createHarness();
    const event = makeEvent();

    const result = await gateway.ingest(event);

    expect(result.outcome).toBe('accepted');
    expect(eventStream.published).toHaveLength(1);
    expect(eventStream.published[0]).toEqual({
      ...event,
      eventTime: new Date(event.eventTime),
    });
    expect(cache.getDedupeEntry('dev-0042', '202612231455')).toEqual({
      value: '1',
      ttlSeconds: 7200,
    });
    expect(metrics.snapshot()).toEqual({
      accepted_events: 1,
      dropped_invalid_events: 0,
      duplicate_events: 0,
      rate_limited_events: 0,
    });
  });

  it('silently drops invalid payloads, logs warning, and increments dropped_invalid_events', async () => {
    const { eventStream, metrics, warn, gateway } = createHarness();

    const result = await gateway.ingest({
      schemaVersion: '1.0',
      clientId: 'demo-tenant-01',
      device: { id: 'dev-0001', name: 'LT-0001', user: 'ana' },
    });

    expect(result.outcome).toBe('dropped_invalid');
    expect(eventStream.published).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(metrics.snapshot().dropped_invalid_events).toBe(1);
  });

  it('filters duplicate events in the same 5-minute event-time window without publishing again', async () => {
    const { eventStream, metrics, gateway } = createHarness();

    const first = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:55:10.000Z' }));
    const second = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:59:59.000Z' }));

    expect(first.outcome).toBe('accepted');
    expect(second.outcome).toBe('duplicate');
    expect(eventStream.published).toHaveLength(1);
    expect(metrics.snapshot().duplicate_events).toBe(1);
  });

  it('allows burst up to rateLimitMax and returns rate_limited afterwards', async () => {
    const { eventStream, metrics, gateway } = createHarness(2);

    const r1 = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:00:00.000Z' }));
    const r2 = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:05:00.000Z' }));
    const r3 = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:10:00.000Z' }));

    expect(r1.outcome).toBe('accepted');
    expect(r2.outcome).toBe('accepted');
    expect(r3).toEqual({ outcome: 'rate_limited', retryAfterSeconds: 30 });
    expect(eventStream.published).toHaveLength(2);
    expect(metrics.snapshot().rate_limited_events).toBe(1);
  });

  it('does not write dedupe key when EventStream.publish fails', async () => {
    const { cache, eventStream, gateway } = createHarness();
    eventStream.shouldThrow = true;

    await expect(gateway.ingest(makeEvent())).rejects.toThrow('simulated stream failure');
    expect(cache.getDedupeEntry('dev-0042', '202612231455')).toBeUndefined();
  });

  it('returns 202 for valid/duplicate/invalid and 429 for rate_limited over HTTP', async () => {
    const { gateway, metrics } = createHarness(3);
    const app = buildServer({ gateway, metrics });

    const invalidRes = await app.inject({
      method: 'POST',
      url: '/v1/telemetry/events',
      payload: { clientId: 'demo-tenant-01' },
    });
    expect(invalidRes.statusCode).toBe(202);

    const validRes = await app.inject({
      method: 'POST',
      url: '/v1/telemetry/events',
      payload: makeEvent({ eventTime: '2026-12-23T14:00:00.000Z' }),
    });
    expect(validRes.statusCode).toBe(202);

    const dupRes = await app.inject({
      method: 'POST',
      url: '/v1/telemetry/events',
      payload: makeEvent({ eventTime: '2026-12-23T14:01:00.000Z' }),
    });
    expect(dupRes.statusCode).toBe(202);

    const thirdRes = await app.inject({
      method: 'POST',
      url: '/v1/telemetry/events',
      payload: makeEvent({ eventTime: '2026-12-23T14:05:00.000Z' }),
    });
    expect(thirdRes.statusCode).toBe(202);

    const limitedRes = await app.inject({
      method: 'POST',
      url: '/v1/telemetry/events',
      payload: makeEvent({ eventTime: '2026-12-23T14:10:00.000Z' }),
    });
    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.headers['retry-after']).toBe('30');

    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toEqual({
      status: 'ok',
      metrics: {
        accepted_events: 2,
        dropped_invalid_events: 1,
        duplicate_events: 1,
        rate_limited_events: 1,
      },
    });

    await app.close();
  });

  it('uses custom dedupeWindowSeconds so 30s events are accepted without dropping', async () => {
    const cache = new InMemoryIngestionCache(10);
    const eventStream = new InMemoryEventStream();
    const metrics = new IngestionMetrics();
    const gateway = new IngestionGateway({
      cache,
      eventStream,
      metrics,
      dedupeWindowSeconds: 30,
      dedupeTtlSeconds: 7200,
      logger: { warn: vi.fn() },
    });

    const first = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:55:05.000Z' }));
    const dup = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:55:25.000Z' }));
    const next = await gateway.ingest(makeEvent({ eventTime: '2026-12-23T14:55:35.000Z' }));

    expect(first.outcome).toBe('accepted');
    expect(dup.outcome).toBe('duplicate');
    expect(next.outcome).toBe('accepted');
    expect(eventStream.published).toHaveLength(2);
    expect(metrics.snapshot().accepted_events).toBe(2);
    expect(metrics.snapshot().duplicate_events).toBe(1);
  });
});
