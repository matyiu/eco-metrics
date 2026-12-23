import type { ContextualMessage, NormalizedTrend } from '@/modules/overview/domain/types';

export type EnergyMetricMode = 'co2' | 'radioactive';

export type EnergyRankingSortBy =
  | 'co2'
  | 'radioactive'
  | 'activeCo2'
  | 'afkCo2'
  | 'activeRadioactive'
  | 'afkRadioactive'
  | 'kwh'
  | 'activeHours'
  | 'afkHours';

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

export interface EnergyRankingItem {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly lastUser: string;
  readonly activeHours: number;
  readonly afkHours: number;
  readonly totalKwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
  readonly activeKgCo2e: number;
  readonly afkKgCo2e: number;
  readonly activeMgRadioactive: number;
  readonly afkMgRadioactive: number;
}

export interface EnergyRankingsResponse {
  readonly clientId: string;
  readonly month: string;
  readonly sortBy: EnergyRankingSortBy;
  readonly items: readonly EnergyRankingItem[];
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
  };
}

export interface DeviceDisplayItem {
  readonly model?: string;
  readonly inches: number;
  readonly powerWatts?: number | null;
}

export interface DeviceComponentImpact {
  readonly kwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
}

export interface DeviceCountryBreakdown {
  readonly countryCode: string;
  readonly cpuKwh: number;
  readonly displayKwh: number;
  readonly afkKwh: number;
  readonly totalKwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
  readonly factor: {
    readonly gCo2ePerKwh: number;
    readonly mgRadioactivePerKwh: number;
    readonly status: 'provisional' | 'final';
    readonly source: string;
  };
}

export interface DeviceAssociatedPrinter {
  readonly printerName: string;
  readonly bwPages: number;
  readonly colorPages: number;
  readonly totalPages: number;
  readonly kgCo2e: number;
}

export interface DeviceDetailResponse {
  readonly clientId: string;
  readonly month: string;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly lastUser: string;
  readonly displays: readonly DeviceDisplayItem[];
  readonly activeHours: number;
  readonly afkHours: number;
  readonly totals: {
    readonly totalKwh: number;
    readonly kgCo2e: number;
    readonly mgRadioactive: number;
  };
  readonly byComponent: {
    readonly cpu: DeviceComponentImpact;
    readonly displays: DeviceComponentImpact;
    readonly afk: DeviceComponentImpact;
  };
  readonly byCountry: readonly DeviceCountryBreakdown[];
  readonly associatedPrinters: readonly DeviceAssociatedPrinter[];
  readonly usesProvisionalFactors: boolean;
}
