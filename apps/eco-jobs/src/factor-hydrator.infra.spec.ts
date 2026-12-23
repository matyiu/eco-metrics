import { randomUUID } from 'node:crypto';
import { STATIC_EMISSION_FACTOR_SOURCE } from '@eco-metrics/domain';
import { MongoClient } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLLECTIONS, MongoPrimaryDb } from './mongo/MongoPrimaryDb.js';

const mongoUrl = process.env['PRIMARY_DB_URL'] ?? 'mongodb://localhost:27017/eco_metrics';
const dbName = `eco_metrics_hydrator_infra_${randomUUID().slice(0, 8)}`;

describe('MongoPrimaryDb emission factor hydration (infra)', () => {
  let mongoAdmin: MongoClient;
  let primaryDb: MongoPrimaryDb;

  beforeAll(async () => {
    mongoAdmin = new MongoClient(mongoUrl);
    await mongoAdmin.connect();
    primaryDb = new MongoPrimaryDb({ url: mongoUrl, dbName });
    await primaryDb.ensureIndexes();
  });

  afterAll(async () => {
    await mongoAdmin.db(dbName).dropDatabase();
    await Promise.allSettled([mongoAdmin.close(), primaryDb.close()]);
  });

  it('upserts provisional factors, protects final factors, and finalizes a month', async () => {
    const db = mongoAdmin.db(dbName);
    const collection = db.collection(COLLECTIONS.emissionFactors);

    const first = await primaryDb.upsertEmissionFactors([
      {
        countryCode: 'ES',
        month: '2026-12',
        gCo2ePerKwh: 155,
        mgRadioactivePerKwh: 0.42,
        status: 'provisional',
        source: STATIC_EMISSION_FACTOR_SOURCE,
      },
      {
        countryCode: 'FR',
        month: '2026-12',
        gCo2ePerKwh: 56,
        mgRadioactivePerKwh: 1.48,
        status: 'provisional',
        source: STATIC_EMISSION_FACTOR_SOURCE,
      },
    ]);
    expect(first).toEqual({ upserted: 2, skippedFinal: 0 });

    const updated = await primaryDb.upsertEmissionFactors([
      {
        countryCode: 'ES',
        month: '2026-12',
        gCo2ePerKwh: 132,
        mgRadioactivePerKwh: 0.42,
        status: 'provisional',
        source: 'electricity-maps-free',
      },
    ]);
    expect(updated).toEqual({ upserted: 1, skippedFinal: 0 });

    const esAfterUpdate = await collection.findOne({ countryCode: 'ES', month: '2026-12' });
    expect(esAfterUpdate?.['gCo2ePerKwh']).toBe(132);
    expect(esAfterUpdate?.['source']).toBe('electricity-maps-free');

    const finalizedCount = await primaryDb.finalizeEmissionFactorsForMonth('2026-12');
    expect(finalizedCount).toBe(2);

    const afterFinal = await primaryDb.upsertEmissionFactors([
      {
        countryCode: 'ES',
        month: '2026-12',
        gCo2ePerKwh: 999,
        mgRadioactivePerKwh: 0,
        status: 'provisional',
        source: 'should-not-overwrite',
      },
    ]);
    expect(afterFinal).toEqual({ upserted: 0, skippedFinal: 1 });

    const esFinal = await collection.findOne({ countryCode: 'ES', month: '2026-12' });
    expect(esFinal?.['status']).toBe('final');
    expect(esFinal?.['gCo2ePerKwh']).toBe(132);
  });
});
