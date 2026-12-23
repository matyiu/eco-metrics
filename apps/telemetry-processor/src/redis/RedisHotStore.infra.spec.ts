import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisHotStore } from './RedisHotStore.js';

const redisUrl = process.env['REDIS_HOT_STORE_URL'] ?? 'redis://localhost:6379';
const runId = randomUUID();
const clientId = `infra-test-${runId}`;
const month = '2026-12';
const date = '2026-12-22';
const deviceId = `dev-${runId}`;
const dedupeKey = `dedupe:${deviceId}:202612221455`;
const deviceKey = `eco:devices:${clientId}:${month}:${deviceId}`;
const dailyKey = `eco:daily:${clientId}:${date}`;
const printerKey = `eco:printers:${clientId}:${month}:hp-laserjet-infra`;
const userPrintKey = `eco:user_prints:${clientId}:${month}:jvalle`;

describe('RedisHotStore (infra)', () => {
  let hotStore: RedisHotStore;
  let admin: Redis;

  beforeAll(() => {
    hotStore = new RedisHotStore({ url: redisUrl });
    admin = new Redis(redisUrl);
  });

  afterAll(async () => {
    await admin.del(dedupeKey, deviceKey, dailyKey, printerKey, userPrintKey);
    await admin.quit();
    await hotStore.close();
  });

  it('checks dedupe keys with MGET and atomically writes eco:* Hashes and dedupe TTL', async () => {
    const missing = await hotStore.getExistingDedupeKeys([dedupeKey, `${dedupeKey}:other`]);
    expect(missing.size).toBe(0);

    await hotStore.applyBatch({
      dedupeKeys: [dedupeKey],
      dedupeTtlSeconds: 120,
      devices: [
        {
          clientId,
          month,
          deviceId,
          deviceName: 'LT-MAD-INFRA',
          lastUser: 'jvalle',
          displaysJson: '[]',
          activeSec: 240,
          afkSec: 60,
          byCountry: {
            ES: { cpuKwh: 0.002, displayKwh: 0.001, afkKwh: 0.0006 },
          },
        },
      ],
      daily: [
        {
          clientId,
          date,
          byCountry: {
            ES: { cpuKwh: 0.002, displayKwh: 0.001, afkKwh: 0.0006 },
          },
          colorPages: 2,
          bwPages: 10,
        },
      ],
      printers: [
        {
          clientId,
          month,
          printerNorm: 'hp-laserjet-infra',
          printerName: 'HP LaserJet Infra',
          lastUser: 'jvalle',
          colorPages: 2,
          bwPages: 10,
        },
      ],
      userPrints: [
        {
          clientId,
          month,
          deviceUser: 'jvalle',
          colorPages: 2,
          bwPages: 10,
        },
      ],
    });

    const found = await hotStore.getExistingDedupeKeys([dedupeKey, `${dedupeKey}:other`]);
    expect([...found]).toEqual([dedupeKey]);

    const ttl = await admin.ttl(dedupeKey);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(120);

    const deviceHash = await admin.hgetall(deviceKey);
    expect(deviceHash['deviceName']).toBe('LT-MAD-INFRA');
    expect(deviceHash['lastUser']).toBe('jvalle');
    expect(Number(deviceHash['activeSec'])).toBe(240);
    expect(Number(deviceHash['afkSec'])).toBe(60);
    expect(Number(deviceHash['cpuKwh:ES'])).toBeCloseTo(0.002, 10);

    const dailyHash = await admin.hgetall(dailyKey);
    expect(Number(dailyHash['colorPages'])).toBe(2);
    expect(Number(dailyHash['bwPages'])).toBe(10);

    const printerHash = await admin.hgetall(printerKey);
    expect(printerHash['printerName']).toBe('HP LaserJet Infra');
    expect(Number(printerHash['bwPages'])).toBe(10);

    const userPrintHash = await admin.hgetall(userPrintKey);
    expect(Number(userPrintHash['colorPages'])).toBe(2);
    expect(Number(userPrintHash['bwPages'])).toBe(10);
  });
});
