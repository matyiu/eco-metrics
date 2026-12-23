import {
  PRINT_CO2E_G_PER_BW_PAGE,
  PRINT_CO2E_G_PER_COLOR_PAGE,
  STATIC_EMISSION_FACTORS,
  STATIC_EMISSION_FACTOR_SOURCE,
  type EmissionFactor,
} from '@eco-metrics/domain';
import type { TenantDailyMetricRecord } from './ports.js';

export interface EmissionTotals {
  readonly energyKgCo2e: number;
  readonly printingKgCo2e: number;
  readonly totalKgCo2e: number;
  readonly mgRadioactive: number;
  readonly totalKwh: number;
  readonly cpuKwh: number;
  readonly displayKwh: number;
  readonly afkKwh: number;
  readonly bwPages: number;
  readonly colorPages: number;
  readonly countries: ReadonlySet<string>;
  readonly usesProvisionalFactors: boolean;
}

const STATIC_FACTOR_BY_COUNTRY = new Map(
  STATIC_EMISSION_FACTORS.map((entry) => [entry.countryCode, entry]),
);

const DEFAULT_STATIC_FACTOR = STATIC_FACTOR_BY_COUNTRY.get('DEFAULT') ?? {
  countryCode: 'DEFAULT',
  gCo2ePerKwh: 450,
  mgRadioactivePerKwh: 0.2,
};

export function factorKey(countryCode: string, month: string): string {
  return `${countryCode.toUpperCase()}:${month}`;
}

export function buildEmissionFactorMap(
  factors: readonly EmissionFactor[],
): Map<string, EmissionFactor> {
  const map = new Map<string, EmissionFactor>();
  for (const factor of factors) {
    map.set(factorKey(factor.countryCode, factor.month), factor);
  }
  return map;
}

export function resolveEmissionFactor(
  countryCode: string,
  month: string,
  factorMap: ReadonlyMap<string, EmissionFactor>,
): EmissionFactor {
  const normalizedCountry = countryCode.toUpperCase();

  const exact = factorMap.get(factorKey(normalizedCountry, month));
  if (exact) return exact;

  const dbDefault = factorMap.get(factorKey('DEFAULT', month));
  if (dbDefault) return dbDefault;

  const staticEntry = STATIC_FACTOR_BY_COUNTRY.get(normalizedCountry) ?? DEFAULT_STATIC_FACTOR;
  return {
    countryCode: staticEntry.countryCode,
    month,
    gCo2ePerKwh: staticEntry.gCo2ePerKwh,
    mgRadioactivePerKwh: staticEntry.mgRadioactivePerKwh,
    status: 'provisional',
    source: STATIC_EMISSION_FACTOR_SOURCE,
  };
}

export function calculatePrintingKgCo2e(bwPages: number, colorPages: number): number {
  return round4(
    (bwPages * PRINT_CO2E_G_PER_BW_PAGE + colorPages * PRINT_CO2E_G_PER_COLOR_PAGE) / 1000,
  );
}

export function aggregateDailyEmissions(
  records: readonly TenantDailyMetricRecord[],
  factorMap: ReadonlyMap<string, EmissionFactor>,
): EmissionTotals {
  let energyKgCo2e = 0;
  let printingKgCo2e = 0;
  let mgRadioactive = 0;
  let cpuKwh = 0;
  let displayKwh = 0;
  let afkKwh = 0;
  let bwPages = 0;
  let colorPages = 0;
  let usesProvisionalFactors = false;
  const countries = new Set<string>();

  for (const record of records) {
    for (const [rawCountry, energy] of Object.entries(record.kwhByCountry)) {
      const country = rawCountry.toUpperCase();
      const countryCpu = energy.cpuKwh ?? 0;
      const countryDisplay = energy.displayKwh ?? 0;
      const countryAfk = energy.afkKwh ?? 0;
      const countryTotalKwh = countryCpu + countryDisplay + countryAfk;

      cpuKwh += countryCpu;
      displayKwh += countryDisplay;
      afkKwh += countryAfk;

      if (countryTotalKwh > 0) {
        countries.add(country);
        const factor = resolveEmissionFactor(country, record.month, factorMap);
        if (factor.status === 'provisional') {
          usesProvisionalFactors = true;
        }
        energyKgCo2e += (countryTotalKwh * factor.gCo2ePerKwh) / 1000;
        mgRadioactive += countryTotalKwh * factor.mgRadioactivePerKwh;
      }
    }

    const dayBw = record.printing?.bwPages ?? 0;
    const dayColor = record.printing?.colorPages ?? 0;
    bwPages += dayBw;
    colorPages += dayColor;
    printingKgCo2e +=
      (dayBw * PRINT_CO2E_G_PER_BW_PAGE + dayColor * PRINT_CO2E_G_PER_COLOR_PAGE) / 1000;
  }

  return {
    energyKgCo2e: round4(energyKgCo2e),
    printingKgCo2e: round4(printingKgCo2e),
    totalKgCo2e: round4(energyKgCo2e + printingKgCo2e),
    mgRadioactive: round4(mgRadioactive),
    totalKwh: round4(cpuKwh + displayKwh + afkKwh),
    cpuKwh: round4(cpuKwh),
    displayKwh: round4(displayKwh),
    afkKwh: round4(afkKwh),
    bwPages,
    colorPages,
    countries,
    usesProvisionalFactors,
  };
}

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
