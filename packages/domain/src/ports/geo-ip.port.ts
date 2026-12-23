/**
 * Strategy port (ADR-04) for resolving an IP address to an ISO 3166-1 alpha-2
 * country code (e.g. "ES", "FR", "DE", "PL").
 */
export interface GeoIpPort {
  /** Resolves an IPv4/IPv6 address to a country code, or null if unknown. */
  lookupCountry(ip: string): Promise<string | null>;
}
