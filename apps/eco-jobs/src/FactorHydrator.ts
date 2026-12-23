import {
  buildStaticEmissionFactorSeed,
  formatPreviousUtcMonth,
  formatUtcMonth,
  type CarbonIntensityPort,
  type EmissionFactor,
  type PrimaryDbPort,
} from '@eco-metrics/domain';
import { FactorHydratorMetrics } from './FactorHydratorMetrics.js';

export interface FactorHydratorLogger {
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

export interface FactorHydratorOptions {
  readonly logger?: FactorHydratorLogger;
  readonly metrics?: FactorHydratorMetrics;
  readonly now?: () => Date;
  readonly defaultFinalizePreviousMonth?: boolean;
}

export interface FactorHydrationOptions {
  readonly month?: string;
  readonly countryCodes?: readonly string[];
  readonly finalizePreviousMonth?: boolean;
}

export interface FactorHydrationResult {
  readonly month: string;
  readonly hydrated: number;
  readonly fallbackUsed: number;
  readonly skippedFinal: number;
  readonly finalized: number;
  readonly failed: number;
}

const defaultLogger: FactorHydratorLogger = {
  warn(message, context) {
    console.warn(message, context ?? {});
  },
  error(message, context) {
    console.error(message, context ?? {});
  },
};

export class FactorHydrator {
  private readonly logger: FactorHydratorLogger;
  private readonly metrics: FactorHydratorMetrics;
  private readonly now: () => Date;
  private readonly defaultFinalizePreviousMonth: boolean;

  constructor(
    private readonly carbonProvider: CarbonIntensityPort,
    private readonly primaryDb: PrimaryDbPort,
    options: FactorHydratorOptions = {},
  ) {
    this.logger = options.logger ?? defaultLogger;
    this.metrics = options.metrics ?? new FactorHydratorMetrics();
    this.now = options.now ?? (() => new Date());
    this.defaultFinalizePreviousMonth = options.defaultFinalizePreviousMonth ?? true;
  }

  async hydrate(options: FactorHydrationOptions = {}): Promise<FactorHydrationResult> {
    this.metrics.incrementRuns();
    const currentDate = this.now();
    const month = options.month ?? formatUtcMonth(currentDate);
    const finalizePreviousMonth =
      options.finalizePreviousMonth ?? this.defaultFinalizePreviousMonth;

    let fallbackUsed = 0;
    let fetchedFactors: readonly EmissionFactor[] = [];

    try {
      fetchedFactors = await this.carbonProvider.fetchMonthlyFactors(month, options.countryCodes);
    } catch (error) {
      fallbackUsed += 1;
      this.metrics.incrementFallbackUsed();
      this.logger.warn(
        'CarbonIntensityPort failed; falling back to static emission factor seed',
        {
          month,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      fetchedFactors = [];
    }

    const staticSeed = buildStaticEmissionFactorSeed(month);
    const mergedByCountry = new Map<string, EmissionFactor>();

    if (fetchedFactors.length === 0 && fallbackUsed === 0) {
      fallbackUsed += 1;
      this.metrics.incrementFallbackUsed();
      this.logger.warn(
        'CarbonIntensityPort returned no emission factors; using static emission factor seed',
        { month },
      );
    }

    for (const factor of fetchedFactors) {
      mergedByCountry.set(factor.countryCode.toUpperCase(), {
        ...factor,
        countryCode: factor.countryCode.toUpperCase(),
        month,
      });
    }

    for (const fallbackFactor of staticSeed) {
      if (!mergedByCountry.has(fallbackFactor.countryCode)) {
        mergedByCountry.set(fallbackFactor.countryCode, fallbackFactor);
        if (fetchedFactors.length > 0) {
          fallbackUsed += 1;
          this.metrics.incrementFallbackUsed();
        }
      }
    }

    const factorsToPersist = Array.from(mergedByCountry.values());
    let hydrated = 0;
    let skippedFinal = 0;
    let finalized = 0;
    let failed = 0;

    try {
      const upsertResult = await this.primaryDb.upsertEmissionFactors(factorsToPersist);
      hydrated = upsertResult.upserted;
      skippedFinal = upsertResult.skippedFinal;
      this.metrics.addHydrated(hydrated);
      this.metrics.addSkippedFinal(skippedFinal);

      if (finalizePreviousMonth) {
        const previousMonth = formatPreviousUtcMonth(currentDate);
        finalized = await this.primaryDb.finalizeEmissionFactorsForMonth(previousMonth);
        this.metrics.addFinalized(finalized);
      }
    } catch (error) {
      failed = 1;
      this.metrics.incrementFailed();
      this.logger.error('Failed to persist emission factors in PrimaryDB', {
        month,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return {
      month,
      hydrated,
      fallbackUsed,
      skippedFinal,
      finalized,
      failed,
    };
  }
}
