import type { LocationSignals, TelemetryEvent } from './telemetry-event.js';

/** Default tenant country code used when no location signal can be resolved. */
export const DEFAULT_TENANT_COUNTRY_CODE = 'ES';

/** Default reporting interval when `activity` is omitted (5 minutes). */
export const DEFAULT_INTERVAL_SECONDS = 300;

/** Default average CPU power (Watts) when `hardware.cpu.powerWatts` is missing or null. */
export const DEFAULT_CPU_AVG_WATTS = 20;

/**
 * Reference display power estimates (Watts) by diagonal size (inches),
 * derived from `eco-metrics-display-estimations`.
 */
const DISPLAY_WATTS_BY_INCHES: readonly { readonly inches: number; readonly watts: number }[] = [
  { inches: 15, watts: 20 },
  { inches: 20, watts: 22 },
  { inches: 21.5, watts: 16 },
  { inches: 22, watts: 18 },
  { inches: 23, watts: 19 },
  { inches: 23.8, watts: 15 },
  { inches: 24, watts: 15 },
  { inches: 24.1, watts: 13 },
  { inches: 27, watts: 24 },
  { inches: 42.5, watts: 75 },
];

/**
 * Common IANA timezone -> ISO 3166-1 alpha-2 country code mapping
 * for anti-VPN detection (Phase 1).
 */
const TIMEZONE_TO_COUNTRY: Readonly<Record<string, string>> = {
  'Europe/Madrid': 'ES',
  'Atlantic/Canary': 'ES',
  'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE',
  'Europe/Warsaw': 'PL',
  'Europe/London': 'GB',
  'Europe/Lisbon': 'PT',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Vienna': 'AT',
  'Europe/Zurich': 'CH',
  'Europe/Dublin': 'IE',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Europe/Prague': 'CZ',
};

export interface ComputedEnergyDelta {
  readonly activeSec: number;
  readonly afkSec: number;
  readonly cpuKwh: number;
  readonly displayKwh: number;
  readonly afkKwh: number;
}

export interface CountryResolutionResult {
  readonly countryCode: string;
  readonly vpnMismatch: boolean;
}

/**
 * Estimates display power draw (Watts) from screen diagonal in inches
 * using the closest known reference profile.
 */
export function estimateDisplayWatts(inches: number): number {
  let closest = DISPLAY_WATTS_BY_INCHES[0]!;
  let minDiff = Math.abs(inches - closest.inches);

  for (let i = 1; i < DISPLAY_WATTS_BY_INCHES.length; i += 1) {
    const candidate = DISPLAY_WATTS_BY_INCHES[i]!;
    const diff = Math.abs(inches - candidate.inches);
    if (diff < minDiff) {
      closest = candidate;
      minDiff = diff;
    }
  }

  return closest.watts;
}

/**
 * Calculates energy consumption deltas (in kWh) and activity seconds
 * for a single `TelemetryEvent` (Contratos - Fase 1).
 */
export function calculateEnergyDelta(event: TelemetryEvent): ComputedEnergyDelta {
  const intervalSeconds = event.activity?.intervalSeconds ?? DEFAULT_INTERVAL_SECONDS;
  const activeSec = event.activity?.activeSeconds ?? intervalSeconds;
  const afkSec = event.activity?.afkSeconds ?? 0;

  const hours = intervalSeconds / 3600;
  const cpuAvgWatts = event.hardware?.cpu?.powerWatts?.avg ?? DEFAULT_CPU_AVG_WATTS;
  const cpuKwh = (cpuAvgWatts * hours) / 1000;

  const displays = event.hardware?.displays ?? [];
  let displayWattsSum = 0;
  for (const display of displays) {
    displayWattsSum += display.powerWatts ?? estimateDisplayWatts(display.inches);
  }
  const displayKwh = (displayWattsSum * hours) / 1000;

  const afkRatio = intervalSeconds > 0 ? Math.min(1, Math.max(0, afkSec / intervalSeconds)) : 0;
  const afkKwh = (cpuKwh + displayKwh) * afkRatio;

  return { activeSec, afkSec, cpuKwh, displayKwh, afkKwh };
}

/**
 * Normalizes a printer name for use as a Redis Hash key segment (`printerNorm`).
 */
export function normalizePrinterName(printerName: string): string {
  return printerName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Extracts an ISO 3166-1 alpha-2 country code hint from an IANA timezone string.
 */
export function countryFromTimezone(timezone: string | null | undefined): string | null {
  if (!timezone) return null;
  return TIMEZONE_TO_COUNTRY[timezone.trim()] ?? null;
}

/**
 * Extracts an ISO 3166-1 alpha-2 country code hint from a BCP 47 locale (e.g. "es-ES" -> "ES").
 */
export function countryFromLocale(locale: string | null | undefined): string | null {
  if (!locale) return null;
  const match = locale.trim().replace('_', '-').match(/^[a-zA-Z]{2,3}-([a-zA-Z]{2})(?:\b|$)/);
  return match?.[1] ? match[1].toUpperCase() : null;
}

/**
 * Anti-VPN country resolution heuristic (Contratos - Fase 1).
 *
 * Prioritizes `timezone` / `locale` when they disagree with `geoIpCountry`.
 * Falls back to `defaultCountryCode` (defaults to tenant Spain `"ES"`) when
 * no signal can be resolved.
 */
export function resolveCountryFromSignals(
  signals: LocationSignals | undefined,
  geoIpCountry: string | null,
  defaultCountryCode: string = DEFAULT_TENANT_COUNTRY_CODE,
): CountryResolutionResult {
  const normalizedIp = geoIpCountry ? geoIpCountry.trim().toUpperCase() : null;
  const tzCountry = countryFromTimezone(signals?.timezone);
  const localeCountry = countryFromLocale(signals?.locale);
  const localHint = tzCountry ?? localeCountry;

  if (normalizedIp && localHint) {
    const matchesAnyLocal = normalizedIp === tzCountry || normalizedIp === localeCountry;
    if (!matchesAnyLocal) {
      return { countryCode: localHint, vpnMismatch: true };
    }
    return { countryCode: normalizedIp, vpnMismatch: false };
  }

  return {
    countryCode: normalizedIp ?? localHint ?? defaultCountryCode.trim().toUpperCase(),
    vpnMismatch: false,
  };
}
