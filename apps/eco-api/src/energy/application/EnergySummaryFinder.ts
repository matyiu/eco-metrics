import { Inject, Injectable } from '@nestjs/common';
import {
  buildContextualMessage,
  type ContextualMessage,
} from '../../shared/domain/contextual-messages.js';
import {
  aggregateDailyEmissions,
  buildEmissionFactorMap,
  round4,
} from '../../shared/domain/emission-calculator.js';
import {
  calculateNormalizedTrend,
  getDaysInMonth,
  getPreviousMonth,
  type NormalizedTrend,
} from '../../shared/domain/normalized-trend.js';
import {
  EMISSION_FACTOR_READ_REPOSITORY,
  TENANT_DAILY_READ_REPOSITORY,
  type EmissionFactorReadRepository,
  type TenantDailyMetricRecord,
  type TenantDailyReadRepository,
} from '../../shared/domain/ports.js';
import {
  DEVICE_MONTHLY_READ_REPOSITORY,
  type DeviceMonthlyReadRepository,
} from '../domain/ports.js';

export interface EnergySummaryQuery {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly now?: Date;
}

export interface EnergyKpiValue {
  readonly value: number;
  readonly trend: NormalizedTrend;
}

export interface DailyEnergyPoint {
  readonly date: string; // YYYY-MM-DD
  readonly totalKwh: number;
  readonly cpuKwh: number;
  readonly displayKwh: number;
  readonly afkKwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
}

export interface EnergySummaryResponse {
  readonly clientId: string;
  readonly month: string;
  readonly kpis: {
    readonly totalKwh: EnergyKpiValue;
    readonly cpuKwh: number;
    readonly displayKwh: number;
    readonly afkKwh: number;
    readonly kgCo2e: EnergyKpiValue;
    readonly mgRadioactive: EnergyKpiValue;
    readonly avgKwhPerDevice: EnergyKpiValue;
    readonly avgKgCo2ePerDevice: EnergyKpiValue;
    readonly avgMgRadioactivePerDevice: EnergyKpiValue;
    readonly deviceCount: number;
  };
  readonly dailySeries: readonly DailyEnergyPoint[];
  readonly contextualMessage: {
    readonly co2: ContextualMessage;
    readonly radioactive: ContextualMessage;
  };
  readonly dataFreshness: {
    readonly hasData: boolean;
    readonly deviceCount: number;
    readonly countries: readonly string[];
    readonly usesProvisionalFactors: boolean;
  };
}

function buildMonthDates(month: string): string[] {
  const days = getDaysInMonth(month);
  return Array.from({ length: days }, (_, idx) => `${month}-${String(idx + 1).padStart(2, '0')}`);
}

@Injectable()
export class EnergySummaryFinder {
  constructor(
    @Inject(TENANT_DAILY_READ_REPOSITORY)
    private readonly dailyRepo: TenantDailyReadRepository,
    @Inject(EMISSION_FACTOR_READ_REPOSITORY)
    private readonly factorRepo: EmissionFactorReadRepository,
    @Inject(DEVICE_MONTHLY_READ_REPOSITORY)
    private readonly deviceRepo: DeviceMonthlyReadRepository,
  ) {}

  async find(query: EnergySummaryQuery): Promise<EnergySummaryResponse> {
    const now = query.now ?? new Date();
    const previousMonth = getPreviousMonth(query.month);
    const months = [query.month, previousMonth];

    const [records, currentDeviceCount, previousDeviceCount] = await Promise.all([
      this.dailyRepo.findByMonths(query.clientId, months),
      this.deviceRepo.countByMonth(query.clientId, query.month),
      this.deviceRepo.countByMonth(query.clientId, previousMonth),
    ]);

    const countryCodes = new Set<string>();
    for (const record of records) {
      for (const country of Object.keys(record.kwhByCountry)) {
        countryCodes.add(country.toUpperCase());
      }
    }

    const factors =
      countryCodes.size > 0
        ? await this.factorRepo.findByCountriesAndMonths([...countryCodes], months)
        : [];
    const factorMap = buildEmissionFactorMap(factors);

    const currentRecords = records.filter((r) => r.month === query.month);
    const previousRecords = records.filter((r) => r.month === previousMonth);

    const current = aggregateDailyEmissions(currentRecords, factorMap);
    const previous = aggregateDailyEmissions(previousRecords, factorMap);

    const recordsByDate = new Map<string, TenantDailyMetricRecord[]>();
    for (const record of currentRecords) {
      const bucket = recordsByDate.get(record.date);
      if (bucket) {
        bucket.push(record);
      } else {
        recordsByDate.set(record.date, [record]);
      }
    }

    const dailySeries: DailyEnergyPoint[] = buildMonthDates(query.month).map((date) => {
      const dayTotals = aggregateDailyEmissions(recordsByDate.get(date) ?? [], factorMap);
      return {
        date,
        totalKwh: dayTotals.totalKwh,
        cpuKwh: dayTotals.cpuKwh,
        displayKwh: dayTotals.displayKwh,
        afkKwh: dayTotals.afkKwh,
        kgCo2e: dayTotals.energyKgCo2e,
        mgRadioactive: dayTotals.mgRadioactive,
      };
    });

    const co2Trend = calculateNormalizedTrend(
      current.energyKgCo2e,
      previous.energyKgCo2e,
      query.month,
      now,
    );
    const radTrend = calculateNormalizedTrend(
      current.mgRadioactive,
      previous.mgRadioactive,
      query.month,
      now,
    );

    const avgKwh = currentDeviceCount > 0 ? round4(current.totalKwh / currentDeviceCount) : 0;
    const prevAvgKwh =
      previousDeviceCount > 0 ? round4(previous.totalKwh / previousDeviceCount) : 0;

    const avgKg = currentDeviceCount > 0 ? round4(current.energyKgCo2e / currentDeviceCount) : 0;
    const prevAvgKg =
      previousDeviceCount > 0 ? round4(previous.energyKgCo2e / previousDeviceCount) : 0;

    const avgMg = currentDeviceCount > 0 ? round4(current.mgRadioactive / currentDeviceCount) : 0;
    const prevAvgMg =
      previousDeviceCount > 0 ? round4(previous.mgRadioactive / previousDeviceCount) : 0;

    return {
      clientId: query.clientId,
      month: query.month,
      kpis: {
        totalKwh: {
          value: current.totalKwh,
          trend: calculateNormalizedTrend(current.totalKwh, previous.totalKwh, query.month, now),
        },
        cpuKwh: current.cpuKwh,
        displayKwh: current.displayKwh,
        afkKwh: current.afkKwh,
        kgCo2e: {
          value: current.energyKgCo2e,
          trend: co2Trend,
        },
        mgRadioactive: {
          value: current.mgRadioactive,
          trend: radTrend,
        },
        avgKwhPerDevice: {
          value: avgKwh,
          trend: calculateNormalizedTrend(avgKwh, prevAvgKwh, query.month, now),
        },
        avgKgCo2ePerDevice: {
          value: avgKg,
          trend: calculateNormalizedTrend(avgKg, prevAvgKg, query.month, now),
        },
        avgMgRadioactivePerDevice: {
          value: avgMg,
          trend: calculateNormalizedTrend(avgMg, prevAvgMg, query.month, now),
        },
        deviceCount: currentDeviceCount,
      },
      dailySeries,
      contextualMessage: {
        co2: buildContextualMessage(current.energyKgCo2e, co2Trend.direction, query.month, 'co2'),
        radioactive: buildContextualMessage(
          current.mgRadioactive,
          radTrend.direction,
          query.month,
          'radioactive',
        ),
      },
      dataFreshness: {
        hasData: currentRecords.length > 0,
        deviceCount: currentDeviceCount,
        countries: Array.from(current.countries).sort(),
        usesProvisionalFactors: current.usesProvisionalFactors,
      },
    };
  }
}
