import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisIngestionCache } from './RedisIngestionCache.js';

const redisUrl = process.env['REDIS_INGESTION_CACHE_URL'] ?? 'redis://localhost:6380';

describe('RedisIngestionCache (infra)', () => {
  const deviceId = `infra-dev-${randomUUID()}`;
  const windowKey = '202612231455';
  let cache: RedisIngestionCache;
  let admin: Redis;

  beforeAll(() => {
    cache = new RedisIngestionCache({
      url: redisUrl,
      rateLimitMax: 2,
      rateLimitWindowSeconds: 600,
    });
    admin = new Redis(redisUrl);
  });

  afterAll(async () => {
    await admin.del(`rl:${deviceId}`, `dedupe:${deviceId}:${windowKey}`);
    await admin.quit();
    await cache.close();
  });

  it('enforces atomic token bucket burst limits and persists dedupe keys with TTL', async () => {
    const r1 = await cache.consumeRateLimit(deviceId);
    const r2 = await cache.consumeRateLimit(deviceId);
    const r3 = await cache.consumeRateLimit(deviceId);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);

    expect(await cache.isDuplicate(deviceId, windowKey)).toBe(false);
    await cache.markProcessed(deviceId, windowKey, 7200);
    expect(await cache.isDuplicate(deviceId, windowKey)).toBe(true);

    const ttl = await admin.ttl(`dedupe:${deviceId}:${windowKey}`);
    expect(ttl).toBeGreaterThan(7000);
    expect(ttl).toBeLessThanOrEqual(7200);
  });
});
