export type EmissionFactorStatus = 'provisional' | 'final';

export interface EmissionFactor {
  readonly countryCode: string;
  readonly month: string;
  readonly gCo2ePerKwh: number;
  readonly mgRadioactivePerKwh: number;
  readonly status: EmissionFactorStatus;
  readonly source: string;
}

export interface StaticEmissionFactorEntry {
  readonly countryCode: string;
  readonly gCo2ePerKwh: number;
  readonly mgRadioactivePerKwh: number;
}

export const STATIC_EMISSION_FACTOR_SOURCE = 'static-seed-ember-owid';

/**
 * Standard A4 80 g/m² printing conversion factors (gCO₂e per page).
 * Defined in `Definición de producto.md`.
 */
export const PRINT_CO2E_G_PER_BW_PAGE = 4.5;
export const PRINT_CO2E_G_PER_COLOR_PAGE = 7.0;

/**
 * High-level radioactive waste / spent nuclear fuel per kWh of nuclear electricity (mg/kWh).
 * Mid-point of documented 2.8–3.4 mg/kWh literature estimates.
 * Applied proportionally to a country's `nuclear_share_elec` percentage; defaults to 0 when
 * nuclear generation share data is missing or zero.
 */
export const NUCLEAR_HLW_MG_PER_KWH = 3.0;

export const STATIC_EMISSION_FACTORS: readonly StaticEmissionFactorEntry[] = [
  { countryCode: 'ES', gCo2ePerKwh: 155, mgRadioactivePerKwh: 0.42 },
  { countryCode: 'FR', gCo2ePerKwh: 56, mgRadioactivePerKwh: 1.48 },
  { countryCode: 'DE', gCo2ePerKwh: 380, mgRadioactivePerKwh: 0.0 },
  { countryCode: 'GB', gCo2ePerKwh: 207, mgRadioactivePerKwh: 0.3 },
  { countryCode: 'IT', gCo2ePerKwh: 315, mgRadioactivePerKwh: 0.0 },
  { countryCode: 'PT', gCo2ePerKwh: 140, mgRadioactivePerKwh: 0.0 },
  { countryCode: 'NL', gCo2ePerKwh: 325, mgRadioactivePerKwh: 0.07 },
  { countryCode: 'BE', gCo2ePerKwh: 145, mgRadioactivePerKwh: 0.96 },
  { countryCode: 'PL', gCo2ePerKwh: 685, mgRadioactivePerKwh: 0.0 },
  { countryCode: 'SE', gCo2ePerKwh: 41, mgRadioactivePerKwh: 0.62 },
  { countryCode: 'NO', gCo2ePerKwh: 29, mgRadioactivePerKwh: 0.0 },
  { countryCode: 'US', gCo2ePerKwh: 385, mgRadioactivePerKwh: 0.38 },
  { countryCode: 'CA', gCo2ePerKwh: 130, mgRadioactivePerKwh: 0.28 },
  { countryCode: 'BR', gCo2ePerKwh: 95, mgRadioactivePerKwh: 0.04 },
  { countryCode: 'JP', gCo2ePerKwh: 475, mgRadioactivePerKwh: 0.16 },
  { countryCode: 'DEFAULT', gCo2ePerKwh: 450, mgRadioactivePerKwh: 0.2 },
];

export function formatUtcMonth(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function formatPreviousUtcMonth(date: Date): string {
  const prev = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
  return formatUtcMonth(prev);
}

export function buildStaticEmissionFactorSeed(month: string): EmissionFactor[] {
  return STATIC_EMISSION_FACTORS.map((entry) => ({
    countryCode: entry.countryCode,
    month,
    gCo2ePerKwh: entry.gCo2ePerKwh,
    mgRadioactivePerKwh: entry.mgRadioactivePerKwh,
    status: 'provisional',
    source: STATIC_EMISSION_FACTOR_SOURCE,
  }));
}
