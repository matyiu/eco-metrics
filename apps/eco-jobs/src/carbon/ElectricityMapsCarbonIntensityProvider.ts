import {
  STATIC_EMISSION_FACTORS,
  STATIC_EMISSION_FACTOR_SOURCE,
  type CarbonIntensityPort,
  type EmissionFactor,
} from '@eco-metrics/domain';

export const ELECTRICITY_MAPS_SOURCE = 'electricity-maps-free';

export interface ElectricityMapsLogger {
  warn(message: string, context?: Record<string, unknown>): void;
}

export interface ElectricityMapsProviderOptions {
  readonly apiKey?: string | undefined;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchFn?: typeof fetch | undefined;
  readonly logger?: ElectricityMapsLogger | undefined;
}

interface ElectricityMapsLatestResponse {
  carbonIntensity?: unknown;
}

const defaultLogger: ElectricityMapsLogger = {
  warn(message, context) {
    console.warn(message, context ?? {});
  },
};

const staticByCountry = new Map(
  STATIC_EMISSION_FACTORS.map((entry) => [entry.countryCode, entry]),
);

const defaultStaticEntry = staticByCountry.get('DEFAULT') ?? {
  countryCode: 'DEFAULT',
  gCo2ePerKwh: 450,
  mgRadioactivePerKwh: 0.2,
};

export class ElectricityMapsCarbonIntensityProvider implements CarbonIntensityPort {
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly logger: ElectricityMapsLogger;

  constructor(options: ElectricityMapsProviderOptions = {}) {
    this.apiKey = options.apiKey?.trim() || undefined;
    this.baseUrl = (options.baseUrl ?? 'https://api.electricitymap.org').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger ?? defaultLogger;
  }

  async fetchMonthlyFactors(
    month: string,
    countryCodes?: readonly string[],
  ): Promise<readonly EmissionFactor[]> {
    const targetCountries = this.resolveTargetCountries(countryCodes);

    if (!this.apiKey) {
      this.logger.warn(
        'ELECTRICITY_MAPS_API_KEY is missing; falling back to static emission factors',
        { month },
      );
      return targetCountries.map((code) => this.buildStaticFactor(code, month));
    }

    const factors: EmissionFactor[] = [];

    for (const countryCode of targetCountries) {
      if (countryCode === 'DEFAULT') {
        factors.push(this.buildStaticFactor('DEFAULT', month));
        continue;
      }

      const fetched = await this.fetchZoneFactor(countryCode, month);
      factors.push(fetched ?? this.buildStaticFactor(countryCode, month));
    }

    return factors;
  }

  private resolveTargetCountries(countryCodes?: readonly string[]): string[] {
    if (!countryCodes || countryCodes.length === 0) {
      return STATIC_EMISSION_FACTORS.map((entry) => entry.countryCode);
    }

    const unique = new Set(
      countryCodes.map((code) => code.trim().toUpperCase()).filter(Boolean),
    );
    unique.add('DEFAULT');
    return Array.from(unique);
  }

  private async fetchZoneFactor(
    countryCode: string,
    month: string,
  ): Promise<EmissionFactor | null> {
    const url = `${this.baseUrl}/v3/carbon-intensity/latest?zone=${encodeURIComponent(countryCode)}`;
    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          'auth-token': this.apiKey!,
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.logger.warn('Electricity Maps API returned non-OK status; using static fallback', {
          countryCode,
          month,
          status: response.status,
        });
        return null;
      }

      const payload = (await response.json()) as ElectricityMapsLatestResponse;
      const carbonIntensity = payload?.carbonIntensity;
      if (
        typeof carbonIntensity !== 'number' ||
        !Number.isFinite(carbonIntensity) ||
        carbonIntensity < 0
      ) {
        this.logger.warn('Electricity Maps API returned invalid carbonIntensity; using static fallback', {
          countryCode,
          month,
        });
        return null;
      }

      const staticEntry = staticByCountry.get(countryCode) ?? defaultStaticEntry;
      return {
        countryCode,
        month,
        gCo2ePerKwh: carbonIntensity,
        mgRadioactivePerKwh: staticEntry.mgRadioactivePerKwh,
        status: 'provisional',
        source: ELECTRICITY_MAPS_SOURCE,
      };
    } catch (error) {
      this.logger.warn('Electricity Maps API request failed; using static fallback', {
        countryCode,
        month,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  private buildStaticFactor(countryCode: string, month: string): EmissionFactor {
    const staticEntry = staticByCountry.get(countryCode) ?? defaultStaticEntry;
    return {
      countryCode,
      month,
      gCo2ePerKwh: staticEntry.gCo2ePerKwh,
      mgRadioactivePerKwh: staticEntry.mgRadioactivePerKwh,
      status: 'provisional',
      source: STATIC_EMISSION_FACTOR_SOURCE,
    };
  }
}
