import type { GeoIpPort } from '@eco-metrics/domain';
import { MockGeoIpProvider } from './MockGeoIpProvider.js';

export type GeoIpProviderDriver = 'mock' | 'maxmind';

/**
 * Composition-root factory selecting the `GeoIpPort` strategy from
 * configuration / environment variables (`GEOIP_PROVIDER`, ADR-04).
 */
export function createGeoIpProvider(
  driver: string = process.env['GEOIP_PROVIDER'] ?? 'mock',
): GeoIpPort {
  switch (driver) {
    case 'mock':
      return new MockGeoIpProvider();
    case 'maxmind':
      throw new Error('GEOIP_PROVIDER="maxmind" is not implemented in Phase 1');
    default:
      throw new Error(
        `Unsupported GEOIP_PROVIDER="${driver}". Expected one of: mock, maxmind`,
      );
  }
}
