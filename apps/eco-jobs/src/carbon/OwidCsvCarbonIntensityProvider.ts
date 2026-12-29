import { readFile } from 'node:fs/promises';
import {
  NUCLEAR_HLW_MG_PER_KWH,
  type CarbonIntensityPort,
  type EmissionFactor,
} from '@eco-metrics/domain';
import countries from 'i18n-iso-countries';

export const OWID_EMBER_CSV_SOURCE = 'owid-ember-csv';

export const DEFAULT_OWID_CSV_URL =
  'https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-data.csv';

export interface OwidCsvLogger {
  warn(message: string, context?: Record<string, unknown>): void;
}

export interface OwidCsvProviderOptions {
  readonly csvPath?: string | undefined;
  readonly csvUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchFn?: typeof fetch | undefined;
  readonly logger?: OwidCsvLogger | undefined;
}

interface ParsedColumnMap {
  readonly codeIdx: number;
  readonly entityIdx: number;
  readonly yearIdx: number;
  readonly dayIdx: number;
  readonly intensityIdx: number;
  readonly nuclearShareIdx: number;
}

interface CandidateRow {
  readonly periodKey: string;
  readonly year: number;
  readonly exactMonthMatch: boolean;
  readonly gCo2ePerKwh: number;
  readonly nuclearShareElec: number | null;
}

const defaultLogger: OwidCsvLogger = {
  warn(message, context) {
    console.warn(message, context ?? {});
  },
};

export class OwidCsvCarbonIntensityProvider implements CarbonIntensityPort {
  private readonly csvPath: string | undefined;
  private readonly csvUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly logger: OwidCsvLogger;

  constructor(options: OwidCsvProviderOptions = {}) {
    this.csvPath = options.csvPath?.trim() || undefined;
    this.csvUrl = options.csvUrl?.trim() || DEFAULT_OWID_CSV_URL;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger ?? defaultLogger;
  }

  async fetchMonthlyFactors(
    month: string,
    countryCodes?: readonly string[],
  ): Promise<readonly EmissionFactor[]> {
    const csvText = await this.loadCsvText(month);
    if (!csvText) {
      return [];
    }

    const parsed = parseOwidEmissionFactorsCsv(csvText, month, countryCodes, this.logger);
    return parsed;
  }

  private async loadCsvText(month: string): Promise<string | null> {
    if (this.csvPath) {
      try {
        return await readFile(this.csvPath, 'utf8');
      } catch (error) {
        this.logger.warn('Failed to read local OWID/Ember CSV file; returning empty set', {
          csvPath: this.csvPath,
          month,
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
    }

    try {
      const response = await this.fetchFn(this.csvUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'eco-metrics-factor-hydrator/1.0',
          Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.1',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.logger.warn('OWID/Ember CSV URL returned non-OK status; returning empty set', {
          csvUrl: this.csvUrl,
          month,
          status: response.status,
        });
        return null;
      }

      return await response.text();
    } catch (error) {
      this.logger.warn('Failed to fetch OWID/Ember CSV URL; returning empty set', {
        csvUrl: this.csvUrl,
        month,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }
}

export function parseOwidEmissionFactorsCsv(
  csvText: string,
  month: string,
  countryCodes?: readonly string[],
  logger: OwidCsvLogger = defaultLogger,
): EmissionFactor[] {
  const cleaned = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
  const rows = parseCsvRows(cleaned);
  if (rows.length < 2) {
    logger.warn('OWID/Ember CSV has no data rows; returning empty set', { month });
    return [];
  }

  const header = rows[0]!.map((col) => col.trim());
  const columns = detectColumns(header);
  if (!columns) {
    logger.warn('OWID/Ember CSV is missing required columns; returning empty set', {
      month,
      header: header.slice(0, 12),
    });
    return [];
  }

  const requested =
    countryCodes && countryCodes.length > 0
      ? new Set(countryCodes.map((code) => code.trim().toUpperCase()).filter(Boolean))
      : null;
  if (requested) {
    requested.add('DEFAULT');
  }

  const targetYear = Number.parseInt(month.slice(0, 4), 10);
  const hasValidTargetYear = Number.isFinite(targetYear);
  const bestByCountry = new Map<string, CandidateRow>();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!;
    const rawCode = row[columns.codeIdx]?.trim().toUpperCase() ?? '';
    const rawEntity = columns.entityIdx >= 0 ? (row[columns.entityIdx]?.trim().toUpperCase() ?? '') : '';
    const countryCode = normalizeCountryCode(rawCode, rawEntity);
    if (!countryCode) continue;
    if (requested && !requested.has(countryCode)) continue;

    const rawIntensity = row[columns.intensityIdx]?.trim() ?? '';
    if (!rawIntensity) continue;
    const gCo2ePerKwh = Number(rawIntensity);
    if (!Number.isFinite(gCo2ePerKwh) || gCo2ePerKwh < 0) continue;

    const rawDay = columns.dayIdx >= 0 ? (row[columns.dayIdx]?.trim() ?? '') : '';
    const rawYear = columns.yearIdx >= 0 ? (row[columns.yearIdx]?.trim() ?? '') : '';
    const parsedYear = parseYear(rawYear, rawDay);
    if (parsedYear === null) continue;

    const exactMonthMatch = rawDay.length >= 7 && rawDay.slice(0, 7) === month;
    const periodKey = rawDay.length >= 7 ? rawDay.slice(0, 7) : String(parsedYear);

    const rawNuclear =
      columns.nuclearShareIdx >= 0 ? (row[columns.nuclearShareIdx]?.trim() ?? '') : '';
    const nuclearShare = rawNuclear ? Number(rawNuclear) : NaN;
    const nuclearShareElec =
      Number.isFinite(nuclearShare) && nuclearShare >= 0 ? nuclearShare : null;

    const candidate: CandidateRow = {
      periodKey,
      year: parsedYear,
      exactMonthMatch,
      gCo2ePerKwh,
      nuclearShareElec,
    };

    const existing = bestByCountry.get(countryCode);
    if (!existing || isBetterCandidate(candidate, existing, hasValidTargetYear ? targetYear : null)) {
      bestByCountry.set(countryCode, candidate);
    }
  }

  return Array.from(bestByCountry.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([countryCode, row]) => ({
      countryCode,
      month,
      gCo2ePerKwh: round4(row.gCo2ePerKwh),
      mgRadioactivePerKwh:
        row.nuclearShareElec !== null && row.nuclearShareElec > 0
          ? round4((row.nuclearShareElec / 100) * NUCLEAR_HLW_MG_PER_KWH)
          : 0,
      status: 'provisional',
      source: OWID_EMBER_CSV_SOURCE,
    }));
}

function detectColumns(header: readonly string[]): ParsedColumnMap | null {
  const indexOf = (candidates: readonly string[]): number =>
    header.findIndex((col) => candidates.includes(col.toLowerCase()));

  const codeIdx = indexOf(['iso_code', 'code']);
  const entityIdx = indexOf(['country', 'entity']);
  const intensityIdx = indexOf(['carbon_intensity_elec', 'co2_intensity__gco2_kwh']);
  const yearIdx = indexOf(['year']);
  const dayIdx = indexOf(['day']);
  const nuclearShareIdx = indexOf(['nuclear_share_elec']);

  if (codeIdx < 0 || intensityIdx < 0 || (yearIdx < 0 && dayIdx < 0)) {
    return null;
  }

  return { codeIdx, entityIdx, yearIdx, dayIdx, intensityIdx, nuclearShareIdx };
}

function normalizeCountryCode(rawCode: string, rawEntity: string): string | null {
  if (rawCode === 'OWID_WRL' || (!rawCode && rawEntity === 'WORLD')) return 'DEFAULT';
  if (!rawCode) return null;
  if (rawCode.startsWith('OWID_')) return null;

  if (rawCode.length === 3) {
    return countries.alpha3ToAlpha2(rawCode) ?? null;
  }

  if (rawCode.length === 2 && countries.isValid(rawCode)) {
    return rawCode;
  }

  return null;
}

function parseYear(rawYear: string, rawDay: string): number | null {
  if (rawYear) {
    const year = Number.parseInt(rawYear, 10);
    if (Number.isFinite(year) && year > 1800 && year < 3000) return year;
  }
  if (rawDay.length >= 4) {
    const year = Number.parseInt(rawDay.slice(0, 4), 10);
    if (Number.isFinite(year) && year > 1800 && year < 3000) return year;
  }
  return null;
}

function isBetterCandidate(
  candidate: CandidateRow,
  existing: CandidateRow,
  targetYear: number | null,
): boolean {
  if (candidate.exactMonthMatch !== existing.exactMonthMatch) {
    return candidate.exactMonthMatch;
  }

  if (targetYear !== null) {
    const candidateEligible = candidate.year <= targetYear;
    const existingEligible = existing.year <= targetYear;
    if (candidateEligible !== existingEligible) {
      return candidateEligible;
    }
  }

  if (candidate.periodKey !== existing.periodKey) {
    return candidate.periodKey > existing.periodKey;
  }

  return candidate.nuclearShareElec !== null && existing.nuclearShareElec === null;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Minimal RFC-4180 CSV parser supporting quoted fields, escaped quotes (""),
 * CRLF/LF newlines, and trailing blank lines.
 */
function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') {
      rows.push(row);
    }
  }

  return rows;
}
