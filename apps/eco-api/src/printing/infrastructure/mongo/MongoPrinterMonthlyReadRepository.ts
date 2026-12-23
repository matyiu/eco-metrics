import { Injectable } from '@nestjs/common';
import { TOP_RANKING_CAP } from '../../../shared/domain/pagination.js';
import { MongoClientProvider } from '../../../shared/mongo/MongoClientProvider.js';
import type {
  PrinterMonthlyMetricRecord,
  PrinterMonthlyReadRepository,
  RankedQueryResult,
} from '../../domain/ports.js';

export const PRINTER_MONTHLY_COLLECTION = 'eco_printer_monthly_metrics';

interface PrinterMonthlyDocument {
  clientId: string;
  month: string;
  printerNameNormalized: string;
  printerName?: string;
  lastUser?: string;
  colorPages?: number;
  bwPages?: number;
  totalPages?: number;
}

@Injectable()
export class MongoPrinterMonthlyReadRepository implements PrinterMonthlyReadRepository {
  constructor(private readonly mongo: MongoClientProvider) {}

  async findTopByMonth(
    clientId: string,
    month: string,
    page: number,
    limit: number,
  ): Promise<RankedQueryResult<PrinterMonthlyMetricRecord>> {
    const db = await this.mongo.getDb();
    const collection = db.collection<PrinterMonthlyDocument>(PRINTER_MONTHLY_COLLECTION);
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
          printerNameNormalized: 1,
          printerName: 1,
          lastUser: 1,
          colorPages: 1,
          bwPages: 1,
          totalPages: 1,
        },
      })
      .sort({ totalPages: -1, printerNameNormalized: 1 })
      .skip(skip)
      .limit(effectiveLimit)
      .toArray();

    return {
      total,
      items: docs.map((doc) => ({
        clientId: doc.clientId,
        month: doc.month,
        printerNameNormalized: doc.printerNameNormalized,
        printerName: doc.printerName ?? doc.printerNameNormalized,
        lastUser: doc.lastUser ?? 'Unknown',
        colorPages: doc.colorPages ?? 0,
        bwPages: doc.bwPages ?? 0,
        totalPages: doc.totalPages ?? (doc.colorPages ?? 0) + (doc.bwPages ?? 0),
      })),
    };
  }

  async findByLastUser(
    clientId: string,
    month: string,
    lastUser: string,
  ): Promise<readonly PrinterMonthlyMetricRecord[]> {
    if (!lastUser) return [];

    const db = await this.mongo.getDb();
    const docs = await db
      .collection<PrinterMonthlyDocument>(PRINTER_MONTHLY_COLLECTION)
      .find(
        { clientId, month, lastUser },
        {
          projection: {
            _id: 0,
            clientId: 1,
            month: 1,
            printerNameNormalized: 1,
            printerName: 1,
            lastUser: 1,
            colorPages: 1,
            bwPages: 1,
            totalPages: 1,
          },
        },
      )
      .sort({ totalPages: -1 })
      .limit(20)
      .toArray();

    return docs.map((doc) => ({
      clientId: doc.clientId,
      month: doc.month,
      printerNameNormalized: doc.printerNameNormalized,
      printerName: doc.printerName ?? doc.printerNameNormalized,
      lastUser: doc.lastUser ?? lastUser,
      colorPages: doc.colorPages ?? 0,
      bwPages: doc.bwPages ?? 0,
      totalPages: doc.totalPages ?? (doc.colorPages ?? 0) + (doc.bwPages ?? 0),
    }));
  }
}
