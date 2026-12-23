import { Inject, Injectable } from '@nestjs/common';
import {
  buildContextualMessage,
  type ContextualMessage,
} from '../../shared/domain/contextual-messages.js';
import { calculatePrintingKgCo2e, round4 } from '../../shared/domain/emission-calculator.js';
import {
  calculateNormalizedTrend,
  getPreviousMonth,
  type NormalizedTrend,
} from '../../shared/domain/normalized-trend.js';
import {
  TENANT_DAILY_READ_REPOSITORY,
  type TenantDailyMetricRecord,
  type TenantDailyReadRepository,
} from '../../shared/domain/ports.js';
import {
  USER_PRINT_MONTHLY_READ_REPOSITORY,
  type UserPrintMonthlyReadRepository,
} from '../domain/ports.js';

export interface PrintingSummaryQuery {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly year: string; // YYYY
  readonly now?: Date;
}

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

function buildYearMonths(year: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
}

function sumPrinting(records: readonly TenantDailyMetricRecord[]): {
  bwPages: number;
  colorPages: number;
  totalPages: number;
  kgCo2e: number;
} {
  let bwPages = 0;
  let colorPages = 0;

  for (const record of records) {
    bwPages += record.printing?.bwPages ?? 0;
    colorPages += record.printing?.colorPages ?? 0;
  }

  return {
    bwPages,
    colorPages,
    totalPages: bwPages + colorPages,
    kgCo2e: calculatePrintingKgCo2e(bwPages, colorPages),
  };
}

@Injectable()
export class PrintingSummaryFinder {
  constructor(
    @Inject(TENANT_DAILY_READ_REPOSITORY)
    private readonly dailyRepo: TenantDailyReadRepository,
    @Inject(USER_PRINT_MONTHLY_READ_REPOSITORY)
    private readonly userPrintRepo: UserPrintMonthlyReadRepository,
  ) {}

  async find(query: PrintingSummaryQuery): Promise<PrintingSummaryResponse> {
    const now = query.now ?? new Date();
    const previousMonth = getPreviousMonth(query.month);
    const yearMonths = buildYearMonths(query.year);
    const monthsToLoad = Array.from(new Set([...yearMonths, query.month, previousMonth]));

    const [records, currentActiveUsers, previousActiveUsers] = await Promise.all([
      this.dailyRepo.findByMonths(query.clientId, monthsToLoad),
      this.userPrintRepo.countByMonth(query.clientId, query.month),
      this.userPrintRepo.countByMonth(query.clientId, previousMonth),
    ]);

    const recordsByMonth = new Map<string, TenantDailyMetricRecord[]>();
    for (const record of records) {
      const bucket = recordsByMonth.get(record.month);
      if (bucket) {
        bucket.push(record);
      } else {
        recordsByMonth.set(record.month, [record]);
      }
    }

    const current = sumPrinting(recordsByMonth.get(query.month) ?? []);
    const previous = sumPrinting(recordsByMonth.get(previousMonth) ?? []);

    const currentAvg = currentActiveUsers > 0 ? round4(current.totalPages / currentActiveUsers) : 0;
    const previousAvg =
      previousActiveUsers > 0 ? round4(previous.totalPages / previousActiveUsers) : 0;

    const monthlySeries: MonthlyPrintingPoint[] = yearMonths.map((monthKey) => {
      const totals = sumPrinting(recordsByMonth.get(monthKey) ?? []);
      return {
        month: monthKey,
        bwPages: totals.bwPages,
        colorPages: totals.colorPages,
        totalPages: totals.totalPages,
        kgCo2e: totals.kgCo2e,
      };
    });

    const co2Trend = calculateNormalizedTrend(current.kgCo2e, previous.kgCo2e, query.month, now);

    return {
      clientId: query.clientId,
      month: query.month,
      year: query.year,
      kpis: {
        totalPages: {
          value: current.totalPages,
          trend: calculateNormalizedTrend(current.totalPages, previous.totalPages, query.month, now),
        },
        bwPages: current.bwPages,
        colorPages: current.colorPages,
        kgCo2e: {
          value: current.kgCo2e,
          trend: co2Trend,
        },
        avgPagesPerUser: {
          value: currentAvg,
          trend: calculateNormalizedTrend(currentAvg, previousAvg, query.month, now),
        },
        activeUsers: currentActiveUsers,
      },
      monthlySeries,
      contextualMessage: buildContextualMessage(
        current.kgCo2e,
        co2Trend.direction,
        query.month,
        'printing',
      ),
      hasData: current.totalPages > 0,
    };
  }
}
