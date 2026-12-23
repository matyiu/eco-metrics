import { Injectable } from '@nestjs/common';
import { TOP_RANKING_CAP } from '../../../shared/domain/pagination.js';
import { MongoClientProvider } from '../../../shared/mongo/MongoClientProvider.js';
import type {
  RankedQueryResult,
  UserPrintMonthlyMetricRecord,
  UserPrintMonthlyReadRepository,
} from '../../domain/ports.js';

export const USER_PRINT_MONTHLY_COLLECTION = 'eco_user_print_monthly_metrics';

interface UserPrintMonthlyDocument {
  clientId: string;
  month: string;
  deviceUser: string;
  colorPages?: number;
  bwPages?: number;
  totalPages?: number;
}

@Injectable()
export class MongoUserPrintMonthlyReadRepository implements UserPrintMonthlyReadRepository {
  constructor(private readonly mongo: MongoClientProvider) {}

  async countByMonth(clientId: string, month: string): Promise<number> {
    const db = await this.mongo.getDb();
    return db
      .collection<UserPrintMonthlyDocument>(USER_PRINT_MONTHLY_COLLECTION)
      .countDocuments({ clientId, month });
  }

  async findTopByMonth(
    clientId: string,
    month: string,
    page: number,
    limit: number,
  ): Promise<RankedQueryResult<UserPrintMonthlyMetricRecord>> {
    const db = await this.mongo.getDb();
    const collection = db.collection<UserPrintMonthlyDocument>(USER_PRINT_MONTHLY_COLLECTION);
    const filter = { clientId, month };

    const rawTotal = await collection.countDocuments(filter);
    const total = Math.min(rawTotal, TOP_RANKING_CAP);
    const skip = (page - 1) * limit;
    if (skip >= total) {
      return { items: [], total };
    }

    const effectiveLimit = Math.min(limit, total - skip);
    const docs = await collection
      .find(filter, {
        projection: {
          _id: 0,
          clientId: 1,
          month: 1,
          deviceUser: 1,
          colorPages: 1,
          bwPages: 1,
          totalPages: 1,
        },
      })
      .sort({ totalPages: -1, deviceUser: 1 })
      .skip(skip)
      .limit(effectiveLimit)
      .toArray();

    return {
      total,
      items: docs.map((doc) => ({
        clientId: doc.clientId,
        month: doc.month,
        deviceUser: doc.deviceUser,
        colorPages: doc.colorPages ?? 0,
        bwPages: doc.bwPages ?? 0,
        totalPages: doc.totalPages ?? (doc.colorPages ?? 0) + (doc.bwPages ?? 0),
      })),
    };
  }
}
