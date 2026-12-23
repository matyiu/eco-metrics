import { afterAll, describe, expect, it } from 'vitest';
import { MongoClientProvider } from './MongoClientProvider.js';
import {
  EMISSION_FACTORS_COLLECTION,
  MongoEmissionFactorReadRepository,
} from './MongoEmissionFactorReadRepository.js';
import {
  MongoTenantDailyReadRepository,
  TENANT_DAILY_COLLECTION,
} from './MongoTenantDailyReadRepository.js';

const SHOULD_RUN_INFRA = process.env['RUN_INFRA_TESTS'] === 'true';

describe.skipIf(!SHOULD_RUN_INFRA)('Mongo read repositories (infra)', () => {
  const provider = new MongoClientProvider();
  const dailyRepo = new MongoTenantDailyReadRepository(provider);
  const factorRepo = new MongoEmissionFactorReadRepository(provider);
  const testClientId = `eco-api-infra-test-${Date.now()}`;

  afterAll(async () => {
    const db = await provider.getDb();
    await db.collection(TENANT_DAILY_COLLECTION).deleteMany({ clientId: testClientId });
    await db.collection(EMISSION_FACTORS_COLLECTION).deleteOne({
      countryCode: 'ZZ',
      month: '2026-12',
    });
    await provider.onModuleDestroy();
  });

  it('reads tenant daily metrics and emission factors from MongoDB', async () => {
    const db = await provider.getDb();
    await db.collection(TENANT_DAILY_COLLECTION).insertOne({
      clientId: testClientId,
      date: '2026-12-01',
      month: '2026-12',
      kwhByCountry: { ZZ: { cpuKwh: 5, displayKwh: 1, afkKwh: 1 } },
      printing: { bwPages: 10, colorPages: 2, totalPages: 12 },
    });
    await db.collection(EMISSION_FACTORS_COLLECTION).insertOne({
      countryCode: 'ZZ',
      month: '2026-12',
      gCo2ePerKwh: 200,
      mgRadioactivePerKwh: 0.1,
      status: 'provisional',
      source: 'infra-test',
    });

    const daily = await dailyRepo.findByMonths(testClientId, ['2026-12']);
    expect(daily).toHaveLength(1);
    expect(daily[0]?.kwhByCountry['ZZ']?.cpuKwh).toBe(5);
    expect(daily[0]?.printing?.totalPages).toBe(12);

    const factors = await factorRepo.findByCountriesAndMonths(['ZZ'], ['2026-12']);
    expect(factors.some((f) => f.countryCode === 'ZZ' && f.gCo2ePerKwh === 200)).toBe(true);
  });
});
