import { describe, expect, it, vi } from 'vitest';
import { createGeoIpProvider } from './createGeoIpProvider.js';
import { MaxMindGeoIpProvider, type MaxMindReader } from './MaxMindGeoIpProvider.js';
import { MockGeoIpProvider } from './MockGeoIpProvider.js';

describe('MaxMindGeoIpProvider', () => {
  it('resolves valid public IPv4 and IPv6 addresses to uppercase ISO alpha-2 codes', async () => {
    const reader: MaxMindReader = {
      get: vi.fn((ip: string) => {
        if (ip === '1.1.1.1') return { country: { iso_code: 'au' } };
        if (ip === '2001:4860:4860::8888') return { country: { iso_code: 'US' } };
        return null;
      }),
    };

    const provider = new MaxMindGeoIpProvider({ reader });

    await expect(provider.lookupCountry(' 1.1.1.1 ')).resolves.toBe('AU');
    await expect(provider.lookupCountry('2001:4860:4860::8888')).resolves.toBe('US');
    await expect(provider.lookupCountry('8.8.4.4')).resolves.toBeNull();
  });

  it('returns null for empty, malformed, loopback, and private/link-local IPs without querying the reader', async () => {
    const getSpy = vi.fn(() => ({ country: { iso_code: 'ES' } }));
    const provider = new MaxMindGeoIpProvider({ reader: { get: getSpy } });

    const ignored = [
      '',
      '   ',
      'not-an-ip',
      '127.0.0.1',
      '10.0.0.42',
      '172.16.5.1',
      '192.168.1.10',
      '169.254.1.1',
      '0.0.0.0',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
    ];

    for (const ip of ignored) {
      await expect(provider.lookupCountry(ip)).resolves.toBeNull();
    }
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('warns once and returns null when dbPath is missing', async () => {
    const warn = vi.fn();
    const provider = new MaxMindGeoIpProvider({ logger: { warn } });

    await expect(provider.lookupCountry('1.1.1.1')).resolves.toBeNull();
    await expect(provider.lookupCountry('8.8.8.8')).resolves.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('warns once and returns null when dbPath cannot be read', async () => {
    const warn = vi.fn();
    const provider = new MaxMindGeoIpProvider({
      dbPath: '/nonexistent/path/dbip-country-lite.mmdb',
      logger: { warn },
    });

    await expect(provider.lookupCountry('1.1.1.1')).resolves.toBeNull();
    await expect(provider.lookupCountry('8.8.8.8')).resolves.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('ignores invalid ISO codes returned by the reader', async () => {
    const reader: MaxMindReader = {
      get: () => ({ country: { iso_code: 'UNKNOWN' } }),
    };
    const provider = new MaxMindGeoIpProvider({ reader });

    await expect(provider.lookupCountry('1.1.1.1')).resolves.toBeNull();
  });
});

describe('createGeoIpProvider', () => {
  it('returns MockGeoIpProvider for "mock" and MaxMindGeoIpProvider for "maxmind"', () => {
    expect(createGeoIpProvider('mock')).toBeInstanceOf(MockGeoIpProvider);
    expect(createGeoIpProvider('maxmind', { dbPath: '/tmp/test.mmdb' })).toBeInstanceOf(
      MaxMindGeoIpProvider,
    );
  });

  it('throws on unsupported driver names', () => {
    expect(() => createGeoIpProvider('unknown-driver')).toThrow(/Unsupported GEOIP_PROVIDER/);
  });
});
