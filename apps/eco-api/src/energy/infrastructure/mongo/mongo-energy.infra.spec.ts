import { afterAll, describe, expect, it } from 'vitest';
import { MongoClientProvider } from '../../../shared/mongo/MongoClientProvider.js';
import {
  DEVICE_MONTHLY_COLLECTION,
  MongoDeviceMonthlyReadRepository,
} from './MongoDeviceMonthlyReadRepository.js';

const SHOULD_RUN_INFRA = process.env['RUN_INFRA_TESTS'] === 'true';

describe.skipIf(!SHOULD_RUN_INFRA)('MongoDeviceMonthlyReadRepository (infra)', () => {
  const provider = new MongoClientProvider();
  const repo = new MongoDeviceMonthlyReadRepository(provider);
  const testClientId = `eco-energy-infra-test-${Date.now()}`;

  afterAll(async () => {
    const db = await provider.getDb();
    await db.collection(DEVICE_MONTHLY_COLLECTION).deleteMany({ clientId: testClientId });
    await provider.onModuleDestroy();
  });

  it('reads monthly device metrics by month and deviceId', async () => {
    const db = await provider.getDb();
    await db.collection(DEVICE_MONTHLY_COLLECTION).insertOne({
      clientId: testClientId,
      month: '2026-12',
      deviceId: 'dev-infra-1',
      deviceName: 'Infra Laptop',
      lastUser: 'alice',
      activeSeconds: 7200,
      afkSeconds: 1800,
      displays: [{ model: 'Dell P2422H', inches: 24, powerWatts: 15 }],
      byCountry: { ES: { cpuKwh: 2, displayKwh: 0.5, afkKwh: 0.25 } },
    });

    expect(await repo.countByMonth(testClientId, '2026-12')).toBe(1);
    const all = await repo.findAllByMonth(testClientId, '2026-12');
    expect(all).toHaveLength(1);
    expect(all[0]?.deviceName).toBe('Infra Laptop');

    const single = await repo.findByDeviceId(testClientId, '2026-12', 'dev-infra-1');
    expect(single?.displays).toHaveLength(1);
    expect(single?.byCountry['ES']?.cpuKwh).toBe(2);

    const missing = await repo.findByDeviceId(testClientId, '2026-12', 'does-not-exist');
    expect(missing).toBeNull();
  });
});
