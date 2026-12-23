import { afterAll, describe, expect, it } from 'vitest';
import { MongoClientProvider } from '../../../shared/mongo/MongoClientProvider.js';
import {
  MongoPrinterMonthlyReadRepository,
  PRINTER_MONTHLY_COLLECTION,
} from './MongoPrinterMonthlyReadRepository.js';
import {
  MongoUserPrintMonthlyReadRepository,
  USER_PRINT_MONTHLY_COLLECTION,
} from './MongoUserPrintMonthlyReadRepository.js';

const SHOULD_RUN_INFRA = process.env['RUN_INFRA_TESTS'] === 'true';

describe.skipIf(!SHOULD_RUN_INFRA)('Mongo printing read repositories (infra)', () => {
  const provider = new MongoClientProvider();
  const printerRepo = new MongoPrinterMonthlyReadRepository(provider);
  const userRepo = new MongoUserPrintMonthlyReadRepository(provider);
  const testClientId = `eco-printing-infra-test-${Date.now()}`;

  afterAll(async () => {
    const db = await provider.getDb();
    await db.collection(PRINTER_MONTHLY_COLLECTION).deleteMany({ clientId: testClientId });
    await db.collection(USER_PRINT_MONTHLY_COLLECTION).deleteMany({ clientId: testClientId });
    await provider.onModuleDestroy();
  });

  it('reads sorted printer and user rankings from MongoDB', async () => {
    const db = await provider.getDb();
    await db.collection(PRINTER_MONTHLY_COLLECTION).insertMany([
      {
        clientId: testClientId,
        month: '2026-12',
        printerNameNormalized: 'hp-a',
        printerName: 'HP A',
        lastUser: 'alice',
        bwPages: 100,
        colorPages: 10,
        totalPages: 110,
      },
      {
        clientId: testClientId,
        month: '2026-12',
        printerNameNormalized: 'hp-b',
        printerName: 'HP B',
        lastUser: 'bob',
        bwPages: 200,
        colorPages: 20,
        totalPages: 220,
      },
    ]);
    await db.collection(USER_PRINT_MONTHLY_COLLECTION).insertMany([
      { clientId: testClientId, month: '2026-12', deviceUser: 'alice', bwPages: 30, colorPages: 5, totalPages: 35 },
      { clientId: testClientId, month: '2026-12', deviceUser: 'bob', bwPages: 90, colorPages: 10, totalPages: 100 },
    ]);

    const printers = await printerRepo.findTopByMonth(testClientId, '2026-12', 1, 10);
    expect(printers.total).toBe(2);
    expect(printers.items[0]?.printerName).toBe('HP B');

    const byUser = await printerRepo.findByLastUser(testClientId, '2026-12', 'alice');
    expect(byUser).toHaveLength(1);
    expect(byUser[0]?.printerName).toBe('HP A');

    const users = await userRepo.findTopByMonth(testClientId, '2026-12', 1, 10);
    expect(users.total).toBe(2);
    expect(users.items[0]?.deviceUser).toBe('bob');
    expect(await userRepo.countByMonth(testClientId, '2026-12')).toBe(2);
  });
});
