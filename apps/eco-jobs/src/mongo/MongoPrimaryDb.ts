import type {
  DeviceMonthlyConsolidationDelta,
  EmissionFactor,
  EmissionFactorUpsertResult,
  PrimaryDbPort,
  PrinterMonthlyConsolidationDelta,
  TenantDailyConsolidationDelta,
  UserPrintMonthlyConsolidationDelta,
} from '@eco-metrics/domain';
import { type Db, MongoClient } from 'mongodb';

export const COLLECTIONS = {
  deviceMonthly: 'eco_device_monthly_metrics',
  tenantDaily: 'eco_tenant_daily_metrics',
  printerMonthly: 'eco_printer_monthly_metrics',
  userPrintMonthly: 'eco_user_print_monthly_metrics',
  emissionFactors: 'eco_emission_factors',
} as const;

export interface MongoPrimaryDbOptions {
  readonly url: string;
  readonly dbName: string;
}

export class MongoPrimaryDb implements PrimaryDbPort {
  private readonly client: MongoClient;
  private readonly dbName: string;
  private db: Db | null = null;

  constructor(options: MongoPrimaryDbOptions) {
    this.client = new MongoClient(options.url);
    this.dbName = options.dbName;
  }

  async connect(): Promise<Db> {
    if (this.db) {
      return this.db;
    }
    await this.client.connect();
    this.db = this.client.db(this.dbName);
    return this.db;
  }

  async ensureIndexes(): Promise<void> {
    const db = await this.connect();

    await Promise.all([
      db.collection(COLLECTIONS.deviceMonthly).createIndexes([
        { key: { clientId: 1, month: 1, deviceId: 1 }, unique: true, name: 'uq_device_monthly' },
        { key: { clientId: 1, month: 1, activeSeconds: -1 }, name: 'idx_device_active_seconds' },
        { key: { clientId: 1, month: 1, afkSeconds: -1 }, name: 'idx_device_afk_seconds' },
      ]),
      db.collection(COLLECTIONS.tenantDaily).createIndexes([
        { key: { clientId: 1, date: 1 }, unique: true, name: 'uq_tenant_daily' },
        { key: { clientId: 1, month: 1, date: 1 }, name: 'idx_tenant_daily_month' },
      ]),
      db.collection(COLLECTIONS.printerMonthly).createIndexes([
        {
          key: { clientId: 1, month: 1, printerNameNormalized: 1 },
          unique: true,
          name: 'uq_printer_monthly',
        },
        { key: { clientId: 1, month: 1, totalPages: -1 }, name: 'idx_printer_total_pages' },
      ]),
      db.collection(COLLECTIONS.userPrintMonthly).createIndexes([
        {
          key: { clientId: 1, month: 1, deviceUser: 1 },
          unique: true,
          name: 'uq_user_print_monthly',
        },
        { key: { clientId: 1, month: 1, totalPages: -1 }, name: 'idx_user_print_total_pages' },
      ]),
      db.collection(COLLECTIONS.emissionFactors).createIndexes([
        { key: { countryCode: 1, month: 1 }, unique: true, name: 'uq_emission_factor' },
      ]),
    ]);
  }

  async seedEmissionFactors(factors: readonly EmissionFactor[]): Promise<void> {
    if (factors.length === 0) return;

    const db = await this.connect();
    await db.collection(COLLECTIONS.emissionFactors).bulkWrite(
      factors.map((factor) => ({
        updateOne: {
          filter: { countryCode: factor.countryCode, month: factor.month },
          update: {
            $setOnInsert: {
              countryCode: factor.countryCode,
              month: factor.month,
              gCo2ePerKwh: factor.gCo2ePerKwh,
              mgRadioactivePerKwh: factor.mgRadioactivePerKwh,
              status: factor.status,
              source: factor.source,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }

  async upsertEmissionFactors(
    factors: readonly EmissionFactor[],
  ): Promise<EmissionFactorUpsertResult> {
    if (factors.length === 0) {
      return { upserted: 0, skippedFinal: 0 };
    }

    const db = await this.connect();
    const collection = db.collection(COLLECTIONS.emissionFactors);
    const months = Array.from(new Set(factors.map((factor) => factor.month)));

    const finalDocs = await collection
      .find(
        { month: { $in: months }, status: 'final' },
        { projection: { countryCode: 1, month: 1 } },
      )
      .toArray();

    const finalKeys = new Set(
      finalDocs.map((doc) => `${String(doc['month'])}:${String(doc['countryCode'])}`),
    );

    const eligibleFactors = factors.filter(
      (factor) => !finalKeys.has(`${factor.month}:${factor.countryCode}`),
    );
    const skippedFinal = factors.length - eligibleFactors.length;

    if (eligibleFactors.length === 0) {
      return { upserted: 0, skippedFinal };
    }

    await collection.bulkWrite(
      eligibleFactors.map((factor) => ({
        updateOne: {
          filter: { countryCode: factor.countryCode, month: factor.month },
          update: {
            $set: {
              countryCode: factor.countryCode,
              month: factor.month,
              gCo2ePerKwh: factor.gCo2ePerKwh,
              mgRadioactivePerKwh: factor.mgRadioactivePerKwh,
              status: factor.status,
              source: factor.source,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );

    return { upserted: eligibleFactors.length, skippedFinal };
  }

  async finalizeEmissionFactorsForMonth(month: string): Promise<number> {
    const db = await this.connect();
    const result = await db
      .collection(COLLECTIONS.emissionFactors)
      .updateMany({ month, status: { $ne: 'final' } }, { $set: { status: 'final' } });
    return result.modifiedCount;
  }

  async applyDeviceMonthlyDelta(delta: DeviceMonthlyConsolidationDelta): Promise<void> {
    const db = await this.connect();
    const inc: Record<string, number> = {};
    const set: Record<string, unknown> = {};

    if (delta.activeSeconds !== 0) inc['activeSeconds'] = delta.activeSeconds;
    if (delta.afkSeconds !== 0) inc['afkSeconds'] = delta.afkSeconds;

    for (const [country, energy] of Object.entries(delta.byCountry)) {
      if (energy.cpuKwh !== 0) inc[`byCountry.${country}.cpuKwh`] = energy.cpuKwh;
      if (energy.displayKwh !== 0) inc[`byCountry.${country}.displayKwh`] = energy.displayKwh;
      if (energy.afkKwh !== 0) inc[`byCountry.${country}.afkKwh`] = energy.afkKwh;
    }

    if (delta.deviceName !== undefined) set['deviceName'] = delta.deviceName;
    if (delta.lastUser !== undefined) set['lastUser'] = delta.lastUser;
    if (delta.displays !== undefined) set['displays'] = delta.displays;

    const update = buildUpdate(inc, set);
    if (!update) return;

    await db.collection(COLLECTIONS.deviceMonthly).updateOne(
      { clientId: delta.clientId, month: delta.month, deviceId: delta.deviceId },
      update,
      { upsert: true },
    );
  }

  async applyTenantDailyDelta(delta: TenantDailyConsolidationDelta): Promise<void> {
    const db = await this.connect();
    const inc: Record<string, number> = {};

    for (const [country, energy] of Object.entries(delta.kwhByCountry)) {
      if (energy.cpuKwh !== 0) inc[`kwhByCountry.${country}.cpuKwh`] = energy.cpuKwh;
      if (energy.displayKwh !== 0) inc[`kwhByCountry.${country}.displayKwh`] = energy.displayKwh;
      if (energy.afkKwh !== 0) inc[`kwhByCountry.${country}.afkKwh`] = energy.afkKwh;
    }

    const totalPages = delta.colorPages + delta.bwPages;
    if (delta.colorPages !== 0) inc['printing.colorPages'] = delta.colorPages;
    if (delta.bwPages !== 0) inc['printing.bwPages'] = delta.bwPages;
    if (totalPages !== 0) inc['printing.totalPages'] = totalPages;

    const update = buildUpdate(inc, { month: delta.month });
    if (!update) return;

    await db.collection(COLLECTIONS.tenantDaily).updateOne(
      { clientId: delta.clientId, date: delta.date },
      update,
      { upsert: true },
    );
  }

  async applyPrinterMonthlyDelta(delta: PrinterMonthlyConsolidationDelta): Promise<void> {
    const db = await this.connect();
    const inc: Record<string, number> = {};
    const set: Record<string, unknown> = {};

    const totalPages = delta.colorPages + delta.bwPages;
    if (delta.colorPages !== 0) inc['colorPages'] = delta.colorPages;
    if (delta.bwPages !== 0) inc['bwPages'] = delta.bwPages;
    if (totalPages !== 0) inc['totalPages'] = totalPages;

    if (delta.printerName !== undefined) set['printerName'] = delta.printerName;
    if (delta.lastUser !== undefined) set['lastUser'] = delta.lastUser;

    const update = buildUpdate(inc, set);
    if (!update) return;

    await db.collection(COLLECTIONS.printerMonthly).updateOne(
      {
        clientId: delta.clientId,
        month: delta.month,
        printerNameNormalized: delta.printerNameNormalized,
      },
      update,
      { upsert: true },
    );
  }

  async applyUserPrintMonthlyDelta(delta: UserPrintMonthlyConsolidationDelta): Promise<void> {
    const db = await this.connect();
    const inc: Record<string, number> = {};

    const totalPages = delta.colorPages + delta.bwPages;
    if (delta.colorPages !== 0) inc['colorPages'] = delta.colorPages;
    if (delta.bwPages !== 0) inc['bwPages'] = delta.bwPages;
    if (totalPages !== 0) inc['totalPages'] = totalPages;

    const update = buildUpdate(inc, {});
    if (!update) return;

    await db.collection(COLLECTIONS.userPrintMonthly).updateOne(
      { clientId: delta.clientId, month: delta.month, deviceUser: delta.deviceUser },
      update,
      { upsert: true },
    );
  }

  async close(): Promise<void> {
    await this.client.close();
    this.db = null;
  }
}

function buildUpdate(
  inc: Record<string, number>,
  set: Record<string, unknown>,
): Record<string, unknown> | null {
  const update: Record<string, unknown> = {};
  if (Object.keys(inc).length > 0) update['$inc'] = inc;
  if (Object.keys(set).length > 0) update['$set'] = set;
  return Object.keys(update).length > 0 ? update : null;
}
