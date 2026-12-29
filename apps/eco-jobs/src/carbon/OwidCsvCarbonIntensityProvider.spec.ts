import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NUCLEAR_HLW_MG_PER_KWH } from '@eco-metrics/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OWID_EMBER_CSV_SOURCE,
  OwidCsvCarbonIntensityProvider,
  parseOwidEmissionFactorsCsv,
} from './OwidCsvCarbonIntensityProvider.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('OwidCsvCarbonIntensityProvider', () => {
  const silentLogger = { warn: vi.fn() };

  it('parses legacy owid-energy-data.csv schema and computes radioactive waste from nuclear_share_elec', () => {
    const csv = [
      'country,year,iso_code,carbon_intensity_elec,nuclear_share_elec',
      'Spain,2023,ESP,162.5,20.0',
      'Spain,2024,ESP,145.2,19.5',
      'France,2024,FRA,52.0,67.0',
      '"Korea, South",2024,KOR,410.3,31.0',
      'Germany,2024,DEU,350.0,0',
      'Norway,2024,NOR,28.5,',
      'World,2024,OWID_WRL,440.0,9.0',
      'Europe,2024,OWID_EUR,250.0,22.0',
      'Spain,2025,ESP,,18.0',
      'Spain,2027,ESP,100.0,15.0',
    ].join('\n');

    const factors = parseOwidEmissionFactorsCsv(csv, '2026-12', undefined, silentLogger);
    const byCode = new Map(factors.map((f) => [f.countryCode, f]));

    // Picks latest valid <= target year (2024, skipping empty 2025 and future 2027)
    expect(byCode.get('ES')).toEqual({
      countryCode: 'ES',
      month: '2026-12',
      gCo2ePerKwh: 145.2,
      mgRadioactivePerKwh: Math.round((19.5 / 100) * NUCLEAR_HLW_MG_PER_KWH * 10_000) / 10_000,
      status: 'provisional',
      source: OWID_EMBER_CSV_SOURCE,
    });

    expect(byCode.get('FR')?.gCo2ePerKwh).toBe(52);
    expect(byCode.get('FR')?.mgRadioactivePerKwh).toBe(2.01);

    // Quoted field with comma parses cleanly
    expect(byCode.get('KR')?.gCo2ePerKwh).toBe(410.3);

    // Zero or missing nuclear share produces 0 (never invented)
    expect(byCode.get('DE')?.mgRadioactivePerKwh).toBe(0);
    expect(byCode.get('NO')?.mgRadioactivePerKwh).toBe(0);

    // OWID_WRL maps to DEFAULT; other OWID_* aggregates are skipped
    expect(byCode.get('DEFAULT')?.gCo2ePerKwh).toBe(440);
    expect(byCode.get('DEFAULT')?.mgRadioactivePerKwh).toBe(0.27);
    expect(byCode.has('EU')).toBe(false);
    expect(factors).toHaveLength(6);
  });

  it('parses OWID electricity-mix grapher monthly CSV and prefers exact YYYY-MM match', () => {
    const csv = [
      'Entity,Code,Day,co2_intensity__gco2_kwh',
      'Spain,ESP,2026-10-01,170.4',
      'Spain,ESP,2026-12-01,132.8',
      'Spain,ESP,2026-11-01,150.1',
      'World,OWID_WRL,2026-11-01,435.0',
    ].join('\r\n');

    const factors = parseOwidEmissionFactorsCsv(csv, '2026-11', ['ES'], silentLogger);
    expect(factors).toEqual([
      {
        countryCode: 'DEFAULT',
        month: '2026-11',
        gCo2ePerKwh: 435,
        mgRadioactivePerKwh: 0,
        status: 'provisional',
        source: OWID_EMBER_CSV_SOURCE,
      },
      {
        countryCode: 'ES',
        month: '2026-11',
        gCo2ePerKwh: 150.1,
        mgRadioactivePerKwh: 0,
        status: 'provisional',
        source: OWID_EMBER_CSV_SOURCE,
      },
    ]);
  });

  it('filters by requested countryCodes while always retaining DEFAULT', () => {
    const csv = [
      'iso_code,year,carbon_intensity_elec,nuclear_share_elec',
      'ESP,2024,145.0,20.0',
      'FRA,2024,52.0,67.0',
      'USA,2024,375.0,18.0',
      'OWID_WRL,2024,440.0,9.0',
    ].join('\n');

    const factors = parseOwidEmissionFactorsCsv(csv, '2026-12', ['ES'], silentLogger);
    expect(factors.map((f) => f.countryCode)).toEqual(['DEFAULT', 'ES']);
  });

  it('reads factors from a local CSV file (manual backup workflow)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'eco-metrics-carbon-'));
    tempDirs.push(dir);
    const csvPath = join(dir, 'owid-energy-data.csv');
    await writeFile(
      csvPath,
      'iso_code,year,carbon_intensity_elec,nuclear_share_elec\nESP,2024,151.0,20.0\nOWID_WRL,2024,438.0,9.0\n',
      'utf8',
    );

    const provider = new OwidCsvCarbonIntensityProvider({ csvPath, logger: silentLogger });
    const factors = await provider.fetchMonthlyFactors('2026-12');

    expect(factors.find((f) => f.countryCode === 'ES')?.gCo2ePerKwh).toBe(151);
    expect(factors.find((f) => f.countryCode === 'ES')?.mgRadioactivePerKwh).toBe(0.6);
    expect(factors.find((f) => f.countryCode === 'DEFAULT')?.gCo2ePerKwh).toBe(438);
  });

  it('fetches CSV from URL and returns empty array on HTTP or read failure', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          'iso_code,year,carbon_intensity_elec,nuclear_share_elec\nPRT,2024,120.0,0\n',
          { status: 200 },
        ),
    );

    const okProvider = new OwidCsvCarbonIntensityProvider({
      csvUrl: 'https://example.test/owid.csv',
      fetchFn: fetchMock,
      logger: silentLogger,
    });
    const okFactors = await okProvider.fetchMonthlyFactors('2026-12');
    expect(okFactors).toHaveLength(1);
    expect(okFactors[0]?.countryCode).toBe('PT');
    expect(okFactors[0]?.gCo2ePerKwh).toBe(120);
    expect(okFactors[0]?.mgRadioactivePerKwh).toBe(0);

    const failingProvider = new OwidCsvCarbonIntensityProvider({
      csvUrl: 'https://example.test/missing.csv',
      fetchFn: async () => new Response('not found', { status: 404 }),
      logger: silentLogger,
    });
    expect(await failingProvider.fetchMonthlyFactors('2026-12')).toEqual([]);

    const missingFileProvider = new OwidCsvCarbonIntensityProvider({
      csvPath: '/tmp/definitely-does-not-exist-eco-metrics.csv',
      logger: silentLogger,
    });
    expect(await missingFileProvider.fetchMonthlyFactors('2026-12')).toEqual([]);
  });
});
