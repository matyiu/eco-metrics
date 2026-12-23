import { parseTelemetryEvent, type TelemetryEventInput } from '@eco-metrics/domain';
import { describe, expect, it } from 'vitest';
import { COUNTRY_PROFILES } from './fleet-profiles.js';
import { FleetSimulator } from './FleetSimulator.js';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function findCountryByIp(ip: string): string | undefined {
  return COUNTRY_PROFILES.find((country) =>
    country.ipPrefixes.some((prefix) => ip.startsWith(`${prefix}.`)),
  )?.code;
}

describe('FleetSimulator', () => {
  it('builds a multi-country fleet covering ES, FR, DE, and PL', () => {
    const simulator = new FleetSimulator({
      deviceCount: 12,
      rng: createSeededRng(42),
    });

    const countries = new Set(simulator.getDevices().map((device) => device.country.code));
    expect(countries).toEqual(new Set(['ES', 'FR', 'DE', 'PL']));
  });

  it('emits valid TelemetryEvent payloads with coherent CPU watts and activity sums', () => {
    const simulator = new FleetSimulator({
      deviceCount: 20,
      intervalSeconds: 300,
      vpnRatio: 0,
      duplicateRatio: 0,
      invalidRatio: 0,
      printRatio: 0.5,
      rng: createSeededRng(7),
    });

    const batch = simulator.nextBatch(new Date('2026-12-23T15:00:00.000Z'));
    expect(batch).toHaveLength(20);

    let printedEvents = 0;
    for (const emission of batch) {
      expect(emission.kind).toBe('valid');
      const parsed = parseTelemetryEvent(emission.payload);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;

      const event = parsed.data;
      expect(event.eventTime).toEqual(new Date('2026-12-23T15:00:00.000Z'));
      expect(event.activity!.activeSeconds + event.activity!.afkSeconds).toBe(300);

      const watts = event.hardware!.cpu!.powerWatts!;
      expect(watts.min).toBeLessThanOrEqual(watts.avg);
      expect(watts.avg).toBeLessThanOrEqual(watts.max);

      expect(event.hardware!.displays!.length).toBeGreaterThanOrEqual(1);
      if (event.printing.length > 0) {
        printedEvents += 1;
      }
    }

    expect(printedEvents).toBeGreaterThan(0);
  });

  it('generates VPN mismatches where publicIp country differs from timezone/locale', () => {
    const simulator = new FleetSimulator({
      deviceCount: 12,
      vpnRatio: 1,
      duplicateRatio: 0,
      invalidRatio: 0,
      rng: createSeededRng(99),
    });

    const batch = simulator.nextBatch(new Date('2026-12-23T15:05:00.000Z'));
    expect(batch.every((emission) => emission.kind === 'vpn')).toBe(true);

    for (const emission of batch) {
      const parsed = parseTelemetryEvent(emission.payload);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;

      const homeCountry = COUNTRY_PROFILES.find(
        (country) => country.timezone === parsed.data.locationSignals?.timezone,
      )?.code;
      const ipCountry = findCountryByIp(parsed.data.locationSignals!.publicIp!);

      expect(ipCountry).toBeDefined();
      expect(ipCountry).not.toBe(homeCountry);
    }
  });

  it('emits duplicate events reusing an earlier valid device.id and eventTime', () => {
    const mixed = new FleetSimulator({
      deviceCount: 40,
      vpnRatio: 0,
      duplicateRatio: 0.35,
      invalidRatio: 0,
      rng: createSeededRng(2026),
    });
    const firstBatch = mixed.nextBatch(new Date('2026-12-23T15:00:00.000Z'));
    const secondBatch = mixed.nextBatch(new Date('2026-12-23T15:05:00.000Z'));

    const allValidKeys = new Set(
      [...firstBatch, ...secondBatch]
        .filter((e) => e.kind === 'valid')
        .map((e) => {
          const event = e.payload as TelemetryEventInput;
          return `${event.device.id}:${event.eventTime}`;
        }),
    );

    const duplicates = [...firstBatch, ...secondBatch].filter((e) => e.kind === 'duplicate');
    expect(duplicates.length).toBeGreaterThan(0);
    for (const dup of duplicates) {
      const parsed = parseTelemetryEvent(dup.payload);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(allValidKeys.has(`${parsed.data.device.id}:${parsed.data.eventTime.toISOString()}`)).toBe(true);
      }
    }
  });

  it('emits invalid payloads that fail TelemetryEvent validation', () => {
    const simulator = new FleetSimulator({
      deviceCount: 15,
      vpnRatio: 0,
      duplicateRatio: 0,
      invalidRatio: 1,
      rng: createSeededRng(55),
    });

    const batch = simulator.nextBatch(new Date('2026-12-23T15:10:00.000Z'));
    expect(batch.every((emission) => emission.kind === 'invalid')).toBe(true);
    for (const emission of batch) {
      expect(parseTelemetryEvent(emission.payload).ok).toBe(false);
    }
  });
});
