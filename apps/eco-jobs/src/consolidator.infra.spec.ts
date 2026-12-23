import { randomUUID } from 'node:crypto';
import { buildStaticEmissionFactorSeed } from '@eco-metrics/domain';
import { Redis } from 'ioredis';
import { MongoClient } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataConsolidator } from './DataConsolidator.js';
import { COLLECTIONS, MongoPrimaryDb } from './mongo/MongoPrimaryDb.js';
import { RedisHotStoreFlush } from './redis/RedisHotStoreFlush.js';

const redisUrl = process.env['REDIS_HOT_STORE_URL'] ?? 'redis://localhost:6379';
const mongoUrl = process.env['PRIMARY_DB_URL'] ?? 'mongodb://localhost:27017/eco_metrics';
const dbName = `eco_metrics_infra_${randomUUID().slice(0, 8)}`;

const runId = randomUUID();
const clientId = `infra-client-${runId}`;
const month = '2026-12';
const date = '2026-12-23';
const deviceId = `dev-${runId}`;
const deviceKey = `eco:devices:${clientId}:${month}:${deviceId}`;
const dailyKey = `eco:daily:${clientId}:${date}`;
const printerKey = `eco:printers:${clientId}:${month}:hp-infra`;
const userPrintKey = `eco:user_prints:${clientId}:${month}:jvalle`;

describe('DataConsolidator + MongoPrimaryDb + RedisHotStoreFlush (infra)', () => {
  let redisAdmin: Redis;
  let mongoAdmin: MongoClient;
  let hotStoreFlush: RedisHotStoreFlush;
  let primaryDb: MongoPrimaryDb;

  beforeAll(async () => {
    redisAdmin = new Redis(redisUrl);
    mongoAdmin = new MongoClient(mongoUrl);
    await mongoAdmin.connect();

    hotStoreFlush = new RedisHotStoreFlush({ url: redisUrl });
    primaryDb = new MongoPrimaryDb({ url: mongoUrl, dbName });
  });

  afterAll(async () => {
    await redisAdmin.del(deviceKey, dailyKey, printerKey, userPrintKey);
    await mongoAdmin.db(dbName).dropDatabase();
    await Promise.allSettled([
      redisAdmin.quit(),
      mongoAdmin.close(),
      hotStoreFlush.close(),
      primaryDb.close(),
    ]);
  });

  it('creates indexes, seeds emission factors idempotently, and flushes eco:* keys into MongoDB', async () => {
    await primaryDb.ensureIndexes();

    const db = mongoAdmin.db(dbName);
    const seed = buildStaticEmissionFactorSeed(month);
    await primaryDb.seedEmissionFactors(seed);

    await db.collection(COLLECTIONS.emissionFactors).updateOne(
      { countryCode: 'ES', month },
      { $set: { status: 'final', gCo2ePerKwh: 123 } },
    );
    await primaryDb.seedEmissionFactors(seed);

    const esFactor = await db
      .collection(COLLECTIONS.emissionFactors)
      .findOne({ countryCode: 'ES', month });
    expect(esFactor?.['status']).toBe('final');
    expect(esFactor?.['gCo2ePerKwh']).toBe(123);

    await redisAdmin.hset(deviceKey, {
      deviceName: 'LT-INFRA',
      lastUser: 'jvalle',
      displaysJson: JSON.stringify([{ model: 'Dell P2422H', inches: 23.8, powerWatts: 15 }]),
      activeSec: '240',
      afkSec: '60',
      'cpuKwh:ES': '0.002',
      'displayKwh:ES': '0.001',
      'afkKwh:ES': '0.0005',
    });
    await redisAdmin.hset(dailyKey, {
      'cpuKwh:ES': '0.002',
      colorPages: '2',
      bwPages: '8',
    });
    await redisAdmin.hset(printerKey, {
      printerName: 'HP Infra',
      lastUser: 'jvalle',
      colorPages: '2',
      bwPages: '8',
    });
    await redisAdmin.hset(userPrintKey, {
      colorPages: '2',
      bwPages: '8',
    });

    const consolidator = new DataConsolidator(hotStoreFlush, primaryDb, {
      keyPattern: `eco:*:${clientId}:*`,
    });

    const result = await consolidator.consolidate();
    expect(result.flushed).toBe(4);
    expect(result.failed).toBe(0);

    const remainingKeys = await hotStoreFlush.scanKeys(`eco:*:${clientId}:*`);
    expect(remainingKeys).toEqual([]);

    const deviceDoc = await db
      .collection(COLLECTIONS.deviceMonthly)
      .findOne({ clientId, month, deviceId });
    expect(deviceDoc?.['deviceName']).toBe('LT-INFRA');
    expect(deviceDoc?.['activeSeconds']).toBe(240);
    expect(deviceDoc?.['byCountry']?.['ES']?.['cpuKwh']).toBeCloseTo(0.002, 10);

    const dailyDoc = await db
      .collection(COLLECTIONS.tenantDaily)
      .findOne({ clientId, date });
    expect(dailyDoc?.['month']).toBe(month);
    expect(dailyDoc?.['printing']?.['totalPages']).toBe(10);

    const printerDoc = await db
      .collection(COLLECTIONS.printerMonthly)
      .findOne({ clientId, month, printerNameNormalized: 'hp-infra' });
    expect(printerDoc?.['totalPages']).toBe(10);

    const userPrintDoc = await db
      .collection(COLLECTIONS.userPrintMonthly)
      .findOne({ clientId, month, deviceUser: 'jvalle' });
    expect(userPrintDoc?.['totalPages']).toBe(10);

    const deviceIndexes = await db.collection(COLLECTIONS.deviceMonthly).indexes();
    expect(deviceIndexes.some((index) => index.name === 'uq_device_monthly')).toBe(true);
  });
});
