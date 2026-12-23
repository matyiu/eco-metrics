import type { GeoIpPort } from '@eco-metrics/domain';

const PREFIX_TO_COUNTRY: readonly { readonly prefix: string; readonly country: string }[] = [
  { prefix: '185.22.14.', country: 'ES' },
  { prefix: '83.45.102.', country: 'ES' },
  { prefix: '90.84.12.', country: 'FR' },
  { prefix: '176.158.44.', country: 'FR' },
  { prefix: '91.64.20.', country: 'DE' },
  { prefix: '217.245.18.', country: 'DE' },
  { prefix: '83.24.71.', country: 'PL' },
  { prefix: '178.42.90.', country: 'PL' },
];

/**
 * Local mock `GeoIpPort` strategy (ADR-04) matching the IP prefixes emitted
 * by `apps/device-simulator`.
 */
export class MockGeoIpProvider implements GeoIpPort {
  async lookupCountry(ip: string): Promise<string | null> {
    const normalized = ip.trim();
    if (!normalized) return null;

    for (const entry of PREFIX_TO_COUNTRY) {
      if (normalized.startsWith(entry.prefix)) {
        return entry.country;
      }
    }

    return null;
  }
}
