import {
  STATIC_EMISSION_FACTORS,
  STATIC_EMISSION_FACTOR_SOURCE,
  type CarbonIntensityPort,
  type EmissionFactor,
  type EmissionFactorUpsertResult,
  type PrimaryDbPort,
} from '@eco-metrics/domain';
import { describe, expect, it, vi } from 'vitest';
import { FactorHydrator } from './FactorHydrator.js';
import { FactorHydratorMetrics } from './FactorHydratorMetrics.js';
import {
  ELECTRICITY_MAPS_SOURCE,
  ElectricityMapsCarbonIntensityProvider,
} from './carbon/ElectricityMapsCarbonIntensityProvider.js';
import { OwidCsvCarbonIntensityProvider } from './carbon/OwidCsvCarbonIntensityProvider.js';
import { StaticCarbonIntensityProvider } from './carbon/StaticCarbonIntensityProvider.js';
import { createCarbonIntensityProvider } from './carbon/create-carbon-intensity-provider.js';

class InMemoryFactorDb implements PrimaryDbPort {
  readonly factors = new Map<string, EmissionFactor>();
  throwOnUpsert = false;

  async ensureIndexes(): Promise<void> {}

  async seedEmissionFactors(factors: readonly EmissionFactor[]): Promise<void> {
    for (const factor of factors) {
      const key = `${factor.month}:${factor.countryCode}`;
      if (!this.factors.has(key)) {
        this.factors.set(key, factor);
      }
    }
  }

  async upsertEmissionFactors(
    factors: readonly EmissionFactor[],
  ): Promise<EmissionFactorUpsertResult> {
    if (this.throwOnUpsert) {
      throw new Error('mongo down');
    }

    let upserted = 0;
    let skippedFinal = 0;
    for (const factor of factors) {
      const key = `${factor.month}:${factor.countryCode}`;
      const existing = this.factors.get(key);
      if (existing?.status === 'final') {
        skippedFinal += 1;
        continue;
      }
      this.factors.set(key, factor);
      upserted += 1;
    }

    return { upserted, skippedFinal };
  }

  async finalizeEmissionFactorsForMonth(month: string): Promise<number> {
    let modified = 0;
    for (const [key, factor] of this.factors.entries()) {
      if (factor.month === month && factor.status !== 'final') {
        this.factors.set(key, { ...factor, status: 'final' });
        modified += 1;
      }
    }
    return modified;
  }

  async applyDeviceMonthlyDelta(): Promise<void> {}
  async applyTenantDailyDelta(): Promise<void> {}
  async applyPrinterMonthlyDelta(): Promise<void> {}
  async applyUserPrintMonthlyDelta(): Promise<void> {}
  async close(): Promise<void> {}
}

describe('FactorHydrator', () => {
  const silentLogger = { warn: vi.fn(), error: vi.fn() };

  it('hydrates factors from CarbonIntensityPort and finalizes the previous month by default', async () => {
    const db = new InMemoryFactorDb();
    await db.upsertEmissionFactors([
      {
        countryCode: 'ES',
        month: '2026-11',
        gCo2ePerKwh: 160,
        mgRadioactivePerKwh: 0.4,
        status: 'provisional',
        source: STATIC_EMISSION_FACTOR_SOURCE,
      },
    ]);

    const provider: CarbonIntensityPort = {
      fetchMonthlyFactors: async (month) => [
        {
          countryCode: 'ES',
          month,
          gCo2ePerKwh: 120,
          mgRadioactivePerKwh: 0.42,
          status: 'provisional',
          source: ELECTRICITY_MAPS_SOURCE,
        },
      ],
    };

    const metrics = new FactorHydratorMetrics();
    const hydrator = new FactorHydrator(provider, db, {
      logger: silentLogger,
      metrics,
      now: () => new Date('2026-12-23T10:00:00.000Z'),
    });

    const result = await hydrator.hydrate();

    expect(result.month).toBe('2026-12');
    expect(result.hydrated).toBe(STATIC_EMISSION_FACTORS.length);
    expect(result.finalized).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.fallbackUsed).toBeGreaterThan(0);

    expect(db.factors.get('2026-12:ES')?.gCo2ePerKwh).toBe(120);
    expect(db.factors.get('2026-12:ES')?.source).toBe(ELECTRICITY_MAPS_SOURCE);
    expect(db.factors.get('2026-12:DEFAULT')?.source).toBe(STATIC_EMISSION_FACTOR_SOURCE);
    expect(db.factors.get('2026-11:ES')?.status).toBe('final');
    expect(metrics.snapshot().runs).toBe(1);
  });

  it('falls back to static seed when provider throws an error', async () => {
    const db = new InMemoryFactorDb();
    const failingProvider: CarbonIntensityPort = {
      fetchMonthlyFactors: async () => {
        throw new Error('network error');
      },
    };

    const hydrator = new FactorHydrator(failingProvider, db, {
      logger: silentLogger,
      now: () => new Date('2026-12-23T10:00:00.000Z'),
    });

    const result = await hydrator.hydrate({ finalizePreviousMonth: false });

    expect(result.fallbackUsed).toBe(1);
    expect(result.hydrated).toBe(STATIC_EMISSION_FACTORS.length);
    expect(result.finalized).toBe(0);
    expect(db.factors.get('2026-12:DEFAULT')).toBeDefined();
    expect(db.factors.get('2026-12:ES')?.source).toBe(STATIC_EMISSION_FACTOR_SOURCE);
  });

  it('does not overwrite existing final factors during hydration', async () => {
    const db = new InMemoryFactorDb();
    await db.upsertEmissionFactors([
      {
        countryCode: 'ES',
        month: '2026-12',
        gCo2ePerKwh: 99,
        mgRadioactivePerKwh: 0.4,
        status: 'final',
        source: 'manual-audit',
      },
    ]);

    const hydrator = new FactorHydrator(new StaticCarbonIntensityProvider(), db, {
      logger: silentLogger,
      now: () => new Date('2026-12-23T10:00:00.000Z'),
    });

    const result = await hydrator.hydrate({ finalizePreviousMonth: false });

    expect(result.skippedFinal).toBe(1);
    expect(result.hydrated).toBe(STATIC_EMISSION_FACTORS.length - 1);
    expect(db.factors.get('2026-12:ES')?.gCo2ePerKwh).toBe(99);
    expect(db.factors.get('2026-12:ES')?.source).toBe('manual-audit');
  });

  it('reports failure cleanly when PrimaryDB throws', async () => {
    const db = new InMemoryFactorDb();
    db.throwOnUpsert = true;

    const hydrator = new FactorHydrator(new StaticCarbonIntensityProvider(), db, {
      logger: silentLogger,
      now: () => new Date('2026-12-23T10:00:00.000Z'),
    });

    const result = await hydrator.hydrate();
    expect(result.failed).toBe(1);
    expect(result.hydrated).toBe(0);
  });
});

describe('CarbonIntensityProvider strategy and ElectricityMaps adapter', () => {
  it('selects static, electricity-maps, and owid-csv providers and rejects unknown drivers', () => {
    expect(createCarbonIntensityProvider({ driver: 'static' })).toBeInstanceOf(
      StaticCarbonIntensityProvider,
    );
    expect(createCarbonIntensityProvider({ driver: 'electricity-maps' })).toBeInstanceOf(
      ElectricityMapsCarbonIntensityProvider,
    );
    expect(createCarbonIntensityProvider({ driver: 'owid-csv' })).toBeInstanceOf(
      OwidCsvCarbonIntensityProvider,
    );
    expect(() => createCarbonIntensityProvider({ driver: 'unknown' })).toThrow(
      /Unsupported CARBON_PROVIDER/,
    );
  });

  it('falls back to static values when ELECTRICITY_MAPS_API_KEY is missing', async () => {
    const provider = new ElectricityMapsCarbonIntensityProvider({
      logger: { warn: vi.fn() },
    });

    const factors = await provider.fetchMonthlyFactors('2026-12', ['ES']);
    expect(factors.find((f) => f.countryCode === 'ES')?.source).toBe(STATIC_EMISSION_FACTOR_SOURCE);
    expect(factors.find((f) => f.countryCode === 'DEFAULT')).toBeDefined();
  });

  it('fetches carbonIntensity from Electricity Maps and preserves static radioactive waste', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('zone=ES')) {
        return new Response(JSON.stringify({ carbonIntensity: 142.5 }), { status: 200 });
      }
      if (url.includes('zone=FR')) {
        return new Response('rate limit', { status: 429 });
      }
      return new Response('not found', { status: 404 });
    });

    const provider = new ElectricityMapsCarbonIntensityProvider({
      apiKey: 'demo-key',
      fetchFn: fetchMock,
      logger: { warn: vi.fn() },
    });

    const factors = await provider.fetchMonthlyFactors('2026-12', ['ES', 'FR']);
    const es = factors.find((f) => f.countryCode === 'ES');
    const fr = factors.find((f) => f.countryCode === 'FR');

    expect(es?.gCo2ePerKwh).toBe(142.5);
    expect(es?.mgRadioactivePerKwh).toBe(0.42);
    expect(es?.source).toBe(ELECTRICITY_MAPS_SOURCE);

    expect(fr?.source).toBe(STATIC_EMISSION_FACTOR_SOURCE);
    expect(fr?.gCo2ePerKwh).toBe(56);
  });
});
