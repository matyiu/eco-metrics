import { Inject, Injectable } from '@nestjs/common';
import {
  buildContextualMessage,
  type ContextualMessage,
} from '../../shared/domain/contextual-messages.js';
import {
  aggregateDailyEmissions,
  buildEmissionFactorMap,
} from '../../shared/domain/emission-calculator.js';
import {
  calculateNormalizedTrend,
  getPreviousMonth,
  type NormalizedTrend,
} from '../../shared/domain/normalized-trend.js';
import {
  EMISSION_FACTOR_READ_REPOSITORY,
  TENANT_DAILY_READ_REPOSITORY,
  type EmissionFactorReadRepository,
  type TenantDailyReadRepository,
} from '../../shared/domain/ports.js';

export interface OverviewQuery {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly year: string; // YYYY
  readonly now?: Date;
}

export interface KpiMetric {
  readonly value: number;
  readonly unit: 'kgCO2e' | 'mg';
  readonly trend: NormalizedTrend;
}

export interface OverviewDataFreshness {
  readonly hasData: boolean;
  readonly countries: readonly string[];
  readonly usesProvisionalFactors: boolean;
}

export interface MonthlyOverviewPoint {
  readonly month: string; // YYYY-MM
  readonly energyKgCo2e: number;
  readonly printingKgCo2e: number;
  readonly totalKgCo2e: number;
  readonly mgRadioactive: number;
}

export interface OverviewResponse {
  readonly clientId: string;
  readonly month: string;
  readonly year: string;
  readonly kpis: {
    readonly totalKgCo2e: KpiMetric;
    readonly printingKgCo2e: KpiMetric;
    readonly energyKgCo2e: KpiMetric;
    readonly mgRadioactive: KpiMetric;
  };
  readonly monthlySeries: readonly MonthlyOverviewPoint[];
  readonly contextualMessage: ContextualMessage;
  readonly dataFreshness: OverviewDataFreshness;
}

function buildYearMonths(year: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
}

@Injectable()
export class OverviewFinder {
  constructor(
    @Inject(TENANT_DAILY_READ_REPOSITORY)
    private readonly dailyRepo: TenantDailyReadRepository,
    @Inject(EMISSION_FACTOR_READ_REPOSITORY)
    private readonly factorRepo: EmissionFactorReadRepository,
  ) {}

  async find(query: OverviewQuery): Promise<OverviewResponse> {
    const now = query.now ?? new Date();
    const previousMonth = getPreviousMonth(query.month);
    const yearMonths = buildYearMonths(query.year);
    const monthsToLoad = Array.from(new Set([...yearMonths, query.month, previousMonth]));

    const records = await this.dailyRepo.findByMonths(query.clientId, monthsToLoad);
    const countryCodes = new Set<string>();
    for (const record of records) {
      for (const country of Object.keys(record.kwhByCountry)) {
        countryCodes.add(country.toUpperCase());
      }
    }

    const factors =
      countryCodes.size > 0
        ? await this.factorRepo.findByCountriesAndMonths([...countryCodes], monthsToLoad)
        : [];
    const factorMap = buildEmissionFactorMap(factors);

    const recordsByMonth = new Map<string, typeof records[number][]>();
    for (const record of records) {
      const bucket = recordsByMonth.get(record.month);
      if (bucket) {
        bucket.push(record);
      } else {
        recordsByMonth.set(record.month, [record]);
      }
    }

    const currentRecords = recordsByMonth.get(query.month) ?? [];
    const previousRecords = recordsByMonth.get(previousMonth) ?? [];

    const currentTotals = aggregateDailyEmissions(currentRecords, factorMap);
    const previousTotals = aggregateDailyEmissions(previousRecords, factorMap);

    const monthlySeries: MonthlyOverviewPoint[] = yearMonths.map((monthKey) => {
      const monthTotals = aggregateDailyEmissions(recordsByMonth.get(monthKey) ?? [], factorMap);
      return {
        month: monthKey,
        energyKgCo2e: monthTotals.energyKgCo2e,
        printingKgCo2e: monthTotals.printingKgCo2e,
        totalKgCo2e: monthTotals.totalKgCo2e,
        mgRadioactive: monthTotals.mgRadioactive,
      };
    });

    const totalTrend = calculateNormalizedTrend(
      currentTotals.totalKgCo2e,
      previousTotals.totalKgCo2e,
      query.month,
      now,
    );

    return {
      clientId: query.clientId,
      month: query.month,
      year: query.year,
      kpis: {
        totalKgCo2e: {
          value: currentTotals.totalKgCo2e,
          unit: 'kgCO2e',
          trend: totalTrend,
        },
        printingKgCo2e: {
          value: currentTotals.printingKgCo2e,
          unit: 'kgCO2e',
          trend: calculateNormalizedTrend(
            currentTotals.printingKgCo2e,
            previousTotals.printingKgCo2e,
            query.month,
            now,
          ),
        },
        energyKgCo2e: {
          value: currentTotals.energyKgCo2e,
          unit: 'kgCO2e',
          trend: calculateNormalizedTrend(
            currentTotals.energyKgCo2e,
            previousTotals.energyKgCo2e,
            query.month,
            now,
          ),
        },
        mgRadioactive: {
          value: currentTotals.mgRadioactive,
          unit: 'mg',
          trend: calculateNormalizedTrend(
            currentTotals.mgRadioactive,
            previousTotals.mgRadioactive,
            query.month,
            now,
          ),
        },
      },
      monthlySeries,
      contextualMessage: buildContextualMessage(
        currentTotals.totalKgCo2e,
        totalTrend.direction,
        query.month,
      ),
      dataFreshness: {
        hasData: currentRecords.length > 0,
        countries: Array.from(currentTotals.countries).sort(),
        usesProvisionalFactors: currentTotals.usesProvisionalFactors,
      },
    };
  }
}
