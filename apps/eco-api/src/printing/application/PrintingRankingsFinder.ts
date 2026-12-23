import { Inject, Injectable } from '@nestjs/common';
import { calculatePrintingKgCo2e } from '../../shared/domain/emission-calculator.js';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/domain/pagination.js';
import {
  PRINTER_MONTHLY_READ_REPOSITORY,
  USER_PRINT_MONTHLY_READ_REPOSITORY,
  type PrinterMonthlyReadRepository,
  type UserPrintMonthlyReadRepository,
} from '../domain/ports.js';

export type PrintingRankingBy = 'printers' | 'users';

export interface PrintingRankingsQuery {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly by: PrintingRankingBy;
  readonly page: number;
  readonly limit: number;
}

export interface PrinterRankingItem {
  readonly printerName: string;
  readonly lastUser: string;
  readonly bwPages: number;
  readonly colorPages: number;
  readonly totalPages: number;
  readonly kgCo2e: number;
}

export interface UserPrintRankingItem {
  readonly deviceUser: string;
  readonly bwPages: number;
  readonly colorPages: number;
  readonly totalPages: number;
  readonly kgCo2e: number;
}

export interface PrintingRankingsResponse {
  readonly clientId: string;
  readonly month: string;
  readonly by: PrintingRankingBy;
  readonly items: readonly PrinterRankingItem[] | readonly UserPrintRankingItem[];
  readonly pagination: PaginationMeta;
}

@Injectable()
export class PrintingRankingsFinder {
  constructor(
    @Inject(PRINTER_MONTHLY_READ_REPOSITORY)
    private readonly printerRepo: PrinterMonthlyReadRepository,
    @Inject(USER_PRINT_MONTHLY_READ_REPOSITORY)
    private readonly userPrintRepo: UserPrintMonthlyReadRepository,
  ) {}

  async find(query: PrintingRankingsQuery): Promise<PrintingRankingsResponse> {
    if (query.by === 'printers') {
      const result = await this.printerRepo.findTopByMonth(
        query.clientId,
        query.month,
        query.page,
        query.limit,
      );

      const items: PrinterRankingItem[] = result.items.map((doc) => ({
        printerName: doc.printerName,
        lastUser: doc.lastUser,
        bwPages: doc.bwPages,
        colorPages: doc.colorPages,
        totalPages: doc.totalPages,
        kgCo2e: calculatePrintingKgCo2e(doc.bwPages, doc.colorPages),
      }));

      return {
        clientId: query.clientId,
        month: query.month,
        by: 'printers',
        items,
        pagination: buildPaginationMeta(query.page, query.limit, result.total),
      };
    }

    const result = await this.userPrintRepo.findTopByMonth(
      query.clientId,
      query.month,
      query.page,
      query.limit,
    );

    const items: UserPrintRankingItem[] = result.items.map((doc) => ({
      deviceUser: doc.deviceUser,
      bwPages: doc.bwPages,
      colorPages: doc.colorPages,
      totalPages: doc.totalPages,
      kgCo2e: calculatePrintingKgCo2e(doc.bwPages, doc.colorPages),
    }));

    return {
      clientId: query.clientId,
      month: query.month,
      by: 'users',
      items,
      pagination: buildPaginationMeta(query.page, query.limit, result.total),
    };
  }
}
