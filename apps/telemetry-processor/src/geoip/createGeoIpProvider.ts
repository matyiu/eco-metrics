import type { GeoIpPort } from '@eco-metrics/domain';
import { MaxMindGeoIpProvider } from './MaxMindGeoIpProvider.js';
import { MockGeoIpProvider } from './MockGeoIpProvider.js';

export type GeoIpProviderDriver = 'mock' | 'maxmind';

export interface CreateGeoIpProviderOptions {
  readonly dbPath?: string | undefined;
}

/**
 * Composition-root factory selecting the `GeoIpPort` strategy from
 * configuration / environment variables (`GEOIP_PROVIDER`, ADR-04).
 */
export function createGeoIpProvider(
  driver: string = process.env['GEOIP_PROVIDER'] ?? 'mock',
  options: CreateGeoIpProviderOptions = {},
): GeoIpPort {
  switch (driver) {
    case 'mock':
      return new MockGeoIpProvider();
    case 'maxmind':
      return new MaxMindGeoIpProvider({
        dbPath: options.dbPath ?? process.env['GEOIP_DB_PATH'],
      });
    default:
      throw new Error(
        `Unsupported GEOIP_PROVIDER="${driver}". Expected one of: mock, maxmind`,
      );
  }
}
