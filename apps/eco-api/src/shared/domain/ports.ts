import type { EmissionFactor, EnergyDelta } from '@eco-metrics/domain';

export interface TenantDailyPrintingRecord {
  readonly colorPages: number;
  readonly bwPages: number;
  readonly totalPages: number;
}

export interface TenantDailyMetricRecord {
  readonly clientId: string;
  readonly date: string; // YYYY-MM-DD
  readonly month: string; // YYYY-MM
  readonly kwhByCountry: Readonly<Record<string, Partial<EnergyDelta>>>;
  readonly printing?: Partial<TenantDailyPrintingRecord>;
}

export const TENANT_DAILY_READ_REPOSITORY = Symbol('TENANT_DAILY_READ_REPOSITORY');
export const EMISSION_FACTOR_READ_REPOSITORY = Symbol('EMISSION_FACTOR_READ_REPOSITORY');

export interface TenantDailyReadRepository {
  findByMonths(
    clientId: string,
    months: readonly string[],
  ): Promise<readonly TenantDailyMetricRecord[]>;
}

export interface EmissionFactorReadRepository {
  findByCountriesAndMonths(
    countryCodes: readonly string[],
    months: readonly string[],
  ): Promise<readonly EmissionFactor[]>;
}
