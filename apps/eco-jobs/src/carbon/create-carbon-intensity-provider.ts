import type { CarbonIntensityPort } from '@eco-metrics/domain';
import {
  ElectricityMapsCarbonIntensityProvider,
  type ElectricityMapsLogger,
} from './ElectricityMapsCarbonIntensityProvider.js';
import { OwidCsvCarbonIntensityProvider } from './OwidCsvCarbonIntensityProvider.js';
import { StaticCarbonIntensityProvider } from './StaticCarbonIntensityProvider.js';

export type CarbonProviderDriver = 'static' | 'electricity-maps' | 'owid-csv';

export interface CarbonProviderFactoryOptions {
  readonly driver: string;
  readonly electricityMapsApiKey?: string | undefined;
  readonly electricityMapsBaseUrl?: string | undefined;
  readonly carbonCsvPath?: string | undefined;
  readonly carbonCsvUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchFn?: typeof fetch | undefined;
  readonly logger?: ElectricityMapsLogger | undefined;
}

export function createCarbonIntensityProvider(
  options: CarbonProviderFactoryOptions,
): CarbonIntensityPort {
  const driver = options.driver.trim().toLowerCase();

  switch (driver) {
    case 'static':
      return new StaticCarbonIntensityProvider();
    case 'electricity-maps':
      return new ElectricityMapsCarbonIntensityProvider({
        apiKey: options.electricityMapsApiKey,
        baseUrl: options.electricityMapsBaseUrl,
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
        logger: options.logger,
      });
    case 'owid-csv':
      return new OwidCsvCarbonIntensityProvider({
        csvPath: options.carbonCsvPath,
        csvUrl: options.carbonCsvUrl,
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
        logger: options.logger,
      });
    default:
      throw new Error(
        `Unsupported CARBON_PROVIDER "${options.driver}". Expected "static", "electricity-maps", or "owid-csv".`,
      );
  }
}
