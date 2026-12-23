export type TrendDirection = 'up' | 'down' | 'flat' | 'no-data';

export interface NormalizedTrend {
  readonly currentDailyRate: number;
  readonly previousDailyRate: number;
  readonly deltaPercent: number | null;
  readonly direction: TrendDirection;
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

export interface ContextualMessage {
  readonly equivalence: {
    readonly label: string;
    readonly value: number;
    readonly unit: string;
  };
  readonly tip: {
    readonly tone: 'positive' | 'actionable' | 'neutral';
    readonly text: string;
  };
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
