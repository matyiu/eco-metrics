import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CPU_AVG_WATTS,
  DEFAULT_TENANT_COUNTRY_CODE,
  calculateEnergyDelta,
  countryFromLocale,
  countryFromTimezone,
  estimateDisplayWatts,
  normalizePrinterName,
  resolveCountryFromSignals,
} from './telemetry-calculations.js';
import type { TelemetryEvent } from './telemetry-event.js';
import { formatDedupeWindow, formatFiveMinuteWindow } from './window.js';

function createBaseEvent(overrides: Partial<TelemetryEvent> = {}): TelemetryEvent {
  return {
    schemaVersion: '1.0',
    eventTime: new Date('2026-12-22T14:57:30.000Z'),
    clientId: 'demo-tenant-01',
    device: { id: 'dev-0001', name: 'LT-MAD-0001', user: 'jvalle' },
    printing: [],
    ...overrides,
  };
}

describe('formatFiveMinuteWindow', () => {
  it('floors UTC event time to the 5-minute bucket YYYYMMDDHHmm', () => {
    expect(formatFiveMinuteWindow(new Date('2026-12-22T14:57:30.000Z'))).toBe('202612221455');
    expect(formatFiveMinuteWindow(new Date('2026-12-22T00:04:59.999Z'))).toBe('202612220000');
  });
});

describe('formatDedupeWindow', () => {
  it('keeps 12-char format for 300s and uses 14-char format for custom windows', () => {
    expect(formatDedupeWindow(new Date('2026-12-22T14:57:30.000Z'), 300)).toBe('202612221455');
    expect(formatDedupeWindow(new Date('2026-12-22T14:55:05.000Z'), 30)).toBe('20261222145500');
    expect(formatDedupeWindow(new Date('2026-12-22T14:55:35.000Z'), 30)).toBe('20261222145530');
    expect(formatDedupeWindow(new Date('2026-12-22T14:55:45.000Z'), 60)).toBe('20261222145500');
    expect(formatDedupeWindow(new Date('2026-12-22T14:57:30.000Z'), 0)).toBe('202612221455');
    expect(formatDedupeWindow(new Date('2026-12-22T14:57:30.000Z'), -10)).toBe('202612221455');
  });
});

describe('estimateDisplayWatts', () => {
  it('returns reference wattages and falls back to the closest size', () => {
    expect(estimateDisplayWatts(23.8)).toBe(15);
    expect(estimateDisplayWatts(27)).toBe(24);
    expect(estimateDisplayWatts(42.5)).toBe(75);
    expect(estimateDisplayWatts(26.5)).toBe(24);
  });
});

describe('calculateEnergyDelta', () => {
  it('calculates cpu, display, and proportional afk energy in kWh', () => {
    const event = createBaseEvent({
      activity: { intervalSeconds: 300, activeSeconds: 200, afkSeconds: 100 },
      hardware: {
        cpu: { model: 'i7', powerWatts: { min: 10, avg: 30, max: 50 } },
        displays: [
          { model: 'Dell P2422H', inches: 23.8, powerWatts: 15 },
          { model: 'HP E27 G5', inches: 27, powerWatts: null }, // fallback -> 24W
        ],
      },
    });

    const result = calculateEnergyDelta(event);
    const hours = 300 / 3600;
    const expectedCpu = (30 * hours) / 1000;
    const expectedDisplay = ((15 + 24) * hours) / 1000;

    expect(result.activeSec).toBe(200);
    expect(result.afkSec).toBe(100);
    expect(result.cpuKwh).toBeCloseTo(expectedCpu, 10);
    expect(result.displayKwh).toBeCloseTo(expectedDisplay, 10);
    expect(result.afkKwh).toBeCloseTo((expectedCpu + expectedDisplay) * (100 / 300), 10);
  });

  it('uses DEFAULT_CPU_AVG_WATTS and default 300s interval when hardware/activity are missing', () => {
    const result = calculateEnergyDelta(createBaseEvent());
    const expectedCpu = (DEFAULT_CPU_AVG_WATTS * (300 / 3600)) / 1000;

    expect(result.activeSec).toBe(300);
    expect(result.afkSec).toBe(0);
    expect(result.cpuKwh).toBeCloseTo(expectedCpu, 10);
    expect(result.displayKwh).toBe(0);
    expect(result.afkKwh).toBe(0);
  });

  it('preserves explicit display powerWatts: 0.0 (DPMS Off) without falling back to size estimate', () => {
    const event = createBaseEvent({
      activity: { intervalSeconds: 300, activeSeconds: 300, afkSeconds: 0 },
      hardware: {
        cpu: { model: 'i5', powerWatts: null },
        displays: [
          { model: 'Built-in eDP-1', inches: 15.6, powerWatts: 0 },
          { model: 'Dell U2723QE', inches: 27, powerWatts: null }, // fallback -> 24W
        ],
      },
    });

    const result = calculateEnergyDelta(event);
    const hours = 300 / 3600;
    const expectedDisplay = (24 * hours) / 1000;

    expect(result.displayKwh).toBeCloseTo(expectedDisplay, 10);
  });
});

describe('normalizePrinterName', () => {
  it('strips diacritics and collapses punctuation/whitespace', () => {
    expect(normalizePrinterName('  HP LaserJet Pro — Recepción #2  ')).toBe(
      'hp-laserjet-pro-recepcion-2',
    );
  });
});

describe('resolveCountryFromSignals', () => {
  it('extracts country hints from timezone and locale', () => {
    expect(countryFromTimezone('Europe/Madrid')).toBe('ES');
    expect(countryFromTimezone('Europe/Moscow')).toBe('RU');
    expect(countryFromTimezone('America/New_York')).toBe('US');
    expect(countryFromTimezone('Asia/Tokyo')).toBe('JP');
    expect(countryFromTimezone('Unknown/Zone')).toBeNull();
    expect(countryFromLocale('fr-FR')).toBe('FR');
    expect(countryFromLocale('en')).toBeNull();
  });

  it('accepts geoIp when it matches local signals', () => {
    expect(
      resolveCountryFromSignals({ timezone: 'Europe/Madrid', locale: 'es-ES' }, 'es'),
    ).toEqual({ countryCode: 'ES', vpnMismatch: false });
  });

  it('detects VPN mismatch and prioritizes timezone over conflicting geoIp', () => {
    expect(
      resolveCountryFromSignals({ timezone: 'Europe/Warsaw', locale: 'pl-PL' }, 'DE'),
    ).toEqual({ countryCode: 'PL', vpnMismatch: true });
  });

  it('prioritizes timezone over both locale and geoIp when timezone differs from locale', () => {
    expect(
      resolveCountryFromSignals({ timezone: 'Europe/Berlin', locale: 'es-ES' }, 'ES'),
    ).toEqual({ countryCode: 'DE', vpnMismatch: true });
  });

  it('prioritizes locale when timezone is unknown and geoIp disagrees', () => {
    expect(resolveCountryFromSignals({ locale: 'fr-FR' }, 'DE')).toEqual({
      countryCode: 'FR',
      vpnMismatch: true,
    });
  });

  it('falls back to tenant default country (ES) when all signals are missing', () => {
    expect(resolveCountryFromSignals(undefined, null)).toEqual({
      countryCode: DEFAULT_TENANT_COUNTRY_CODE,
      vpnMismatch: false,
    });
    expect(resolveCountryFromSignals(undefined, null, 'PT')).toEqual({
      countryCode: 'PT',
      vpnMismatch: false,
    });
  });
});
