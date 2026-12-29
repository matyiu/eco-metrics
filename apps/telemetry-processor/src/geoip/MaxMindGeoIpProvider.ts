import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import type { GeoIpPort } from '@eco-metrics/domain';
import { Reader, type CountryResponse } from 'mmdb-lib';

export interface MaxMindGeoIpLogger {
  warn(message: string, context?: Record<string, unknown>): void;
}

export interface MaxMindCountryRecord {
  readonly country?:
    | {
        readonly iso_code?: string | undefined;
      }
    | undefined;
}

export interface MaxMindReader {
  get(ip: string): MaxMindCountryRecord | null;
}

export interface MaxMindGeoIpProviderOptions {
  readonly dbPath?: string | undefined;
  readonly reader?: MaxMindReader | undefined;
  readonly logger?: MaxMindGeoIpLogger | undefined;
}

const defaultLogger: MaxMindGeoIpLogger = {
  warn(message, context) {
    console.warn(message, context ?? {});
  },
};

/**
 * Offline `GeoIpPort` strategy (ADR-04) backed by a local MMDB file such as
 * **DB-IP Country Lite** (CC BY 4.0, no account required) or **MaxMind
 * GeoLite2 Country**.
 *
 * Raw `publicIp` values are resolved strictly in-process and never leave the host.
 */
export class MaxMindGeoIpProvider implements GeoIpPort {
  private readonly dbPath: string | undefined;
  private readonly logger: MaxMindGeoIpLogger;
  private reader: MaxMindReader | null;
  private loadPromise: Promise<MaxMindReader | null> | null = null;
  private loadFailed = false;

  constructor(options: MaxMindGeoIpProviderOptions = {}) {
    this.dbPath = options.dbPath?.trim() || undefined;
    this.logger = options.logger ?? defaultLogger;
    this.reader = options.reader ?? null;
  }

  async lookupCountry(ip: string): Promise<string | null> {
    const normalized = ip.trim();
    if (!normalized) return null;

    const ipVersion = isIP(normalized);
    if (ipVersion === 0 || isNonPublicIp(normalized, ipVersion)) {
      return null;
    }

    const reader = await this.getReader();
    if (!reader) return null;

    try {
      const record = reader.get(normalized);
      const isoCode = record?.country?.iso_code?.trim().toUpperCase();
      return isoCode && /^[A-Z]{2}$/.test(isoCode) ? isoCode : null;
    } catch (error) {
      this.logger.warn('MMDB lookup failed; returning null', {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  private async getReader(): Promise<MaxMindReader | null> {
    if (this.reader) return this.reader;
    if (this.loadFailed) return null;

    if (!this.loadPromise) {
      this.loadPromise = this.loadReader();
    }

    return this.loadPromise;
  }

  private async loadReader(): Promise<MaxMindReader | null> {
    if (!this.dbPath) {
      this.loadFailed = true;
      this.logger.warn(
        'GEOIP_DB_PATH is missing for GEOIP_PROVIDER="maxmind"; falling back to local signals/default country',
      );
      return null;
    }

    try {
      const buffer = await readFile(this.dbPath);
      this.reader = new Reader<CountryResponse>(buffer);
      return this.reader;
    } catch (error) {
      this.loadFailed = true;
      this.logger.warn(
        'Failed to load MMDB database for GEOIP_PROVIDER="maxmind"; falling back to local signals/default country',
        {
          dbPath: this.dbPath,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      return null;
    }
  }
}

/**
 * Skips loopback, RFC 1918, link-local, and unique-local addresses so they
 * never trigger misleading country hits.
 */
function isNonPublicIp(ip: string, version: number): boolean {
  if (version === 4) {
    const parts = ip.split('.').map((octet) => Number.parseInt(octet, 10));
    const a = parts[0] ?? -1;
    const b = parts[1] ?? -1;

    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }

  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true;
  }
  return false;
}
