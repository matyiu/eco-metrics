import { randomUUID } from 'node:crypto';
import type { TelemetryEvent } from '@eco-metrics/domain';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisStreamsEventStream } from './RedisStreamsEventStream.js';

const redisUrl = process.env['REDIS_HOT_STORE_URL'] ?? 'redis://localhost:6379';
const streamKey = `eco:telemetry:infra-test:${randomUUID()}`;
const group = 'infra-test-processors';
const consumer = 'infra-test-consumer';

describe('RedisStreamsEventStream (infra)', () => {
  let adapter: RedisStreamsEventStream;
  let admin: Redis;

  beforeAll(() => {
    adapter = new RedisStreamsEventStream({ url: redisUrl, streamKey });
    admin = new Redis(redisUrl);
  });

  afterAll(async () => {
    await admin.del(streamKey);
    await admin.quit();
    await adapter.close();
  });

  it('publishes, reads via consumer group, and acknowledges a real event in redis-hot-store', async () => {
    const event: TelemetryEvent = {
      schemaVersion: '1.0',
      eventTime: new Date('2026-12-22T14:55:00.000Z'),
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
    };

    const messageId = await adapter.publish(event);
    expect(messageId).toMatch(/^\d+-\d+$/);

    const messages = await adapter.readGroup({
      group,
      consumer,
      count: 10,
      blockMs: 500,
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.id).toBe(messageId);
    expect(messages[0]?.payload).toEqual(event);

    const acked = await adapter.acknowledge(group, [messageId]);
    expect(acked).toBe(1);

    const remaining = await adapter.readGroup({
      group,
      consumer,
      count: 10,
    });
    expect(remaining).toHaveLength(0);
  });
});
