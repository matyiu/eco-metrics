import type { ContextualMessage, NormalizedTrend } from '@/modules/overview/domain/types';

export interface PrintingKpiValue {
  readonly value: number;
  readonly trend: NormalizedTrend;
}

export interface MonthlyPrintingPoint {
  readonly month: string; // YYYY-MM
  readonly bwPages: number;
  readonly colorPages: number;
  readonly totalPages: number;
  readonly kgCo2e: number;
}

export interface PrintingSummaryResponse {
  readonly clientId: string;
  readonly month: string;
  readonly year: string;
  readonly kpis: {
    readonly totalPages: PrintingKpiValue;
    readonly bwPages: number;
    readonly colorPages: number;
    readonly kgCo2e: PrintingKpiValue;
    readonly avgPagesPerUser: PrintingKpiValue;
    readonly activeUsers: number;
  };
  readonly monthlySeries: readonly MonthlyPrintingPoint[];
  readonly contextualMessage: ContextualMessage;
  readonly hasData: boolean;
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

export interface PaginationMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
}

export interface PrintingRankingsResponse {
  readonly clientId: string;
  readonly month: string;
  readonly by: 'printers' | 'users';
  readonly items: readonly PrinterRankingItem[] | readonly UserPrintRankingItem[];
  readonly pagination: PaginationMeta;
}
