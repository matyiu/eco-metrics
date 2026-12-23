import { Injectable } from '@nestjs/common';
import type {
  TenantDailyMetricRecord,
  TenantDailyReadRepository,
} from '../../domain/ports.js';
import { MongoClientProvider } from './MongoClientProvider.js';

export const TENANT_DAILY_COLLECTION = 'eco_tenant_daily_metrics';

interface TenantDailyDocument {
  clientId: string;
  date: string;
  month: string;
  kwhByCountry?: Record<string, { cpuKwh?: number; displayKwh?: number; afkKwh?: number }>;
  printing?: { colorPages?: number; bwPages?: number; totalPages?: number };
}

@Injectable()
export class MongoTenantDailyReadRepository implements TenantDailyReadRepository {
  constructor(private readonly mongo: MongoClientProvider) {}

  async findByMonths(
    clientId: string,
    months: readonly string[],
  ): Promise<readonly TenantDailyMetricRecord[]> {
    if (months.length === 0) return [];

    const db = await this.mongo.getDb();
    const docs = await db
      .collection<TenantDailyDocument>(TENANT_DAILY_COLLECTION)
      .find(
        { clientId, month: { $in: [...months] } },
        { projection: { _id: 0, clientId: 1, date: 1, month: 1, kwhByCountry: 1, printing: 1 } },
      )
      .sort({ date: 1 })
      .toArray();

    return docs.map((doc) => ({
      clientId: doc.clientId,
      date: doc.date,
      month: doc.month,
      kwhByCountry: doc.kwhByCountry ?? {},
      ...(doc.printing ? { printing: doc.printing } : {}),
    }));
  }
}
