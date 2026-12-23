import type { TelemetryEventInput } from '@eco-metrics/domain';
import {
  buildFleet,
  COUNTRY_PROFILES,
  type CountryProfile,
  type SimulatedDevice,
} from './fleet-profiles.js';

export type EmissionKind = 'valid' | 'vpn' | 'duplicate' | 'invalid';

export interface SimulatedEmission {
  readonly kind: EmissionKind;
  readonly payload: unknown;
}

export interface FleetSimulatorOptions {
  readonly clientId?: string | undefined;
  readonly deviceCount?: number | undefined;
  readonly intervalSeconds?: number | undefined;
  readonly vpnRatio?: number | undefined;
  readonly duplicateRatio?: number | undefined;
  readonly invalidRatio?: number | undefined;
  readonly printRatio?: number | undefined;
  readonly rng?: (() => number) | undefined;
}

/**
 * Generates realistic multi-country TelemetryEvent batches covering:
 * - ES, FR, DE, PL fleet profiles (CPU min/avg/max, displays, activity/AFK, printing)
 * - VPN location mismatches (`publicIp` country != `timezone`/`locale`)
 * - Duplicate events (same `device.id` and `eventTime`)
 * - Invalid payloads (missing mandatory fields for drop-without-400 verification)
 */
export class FleetSimulator {
  private readonly clientId: string;
  private readonly intervalSeconds: number;
  private readonly vpnRatio: number;
  private readonly duplicateRatio: number;
  private readonly invalidRatio: number;
  private readonly printRatio: number;
  private readonly rng: () => number;
  private readonly fleet: readonly SimulatedDevice[];
  private readonly recentValidEvents: TelemetryEventInput[] = [];

  constructor(options: FleetSimulatorOptions = {}) {
    this.clientId = options.clientId ?? 'demo-tenant-01';
    this.intervalSeconds = options.intervalSeconds ?? 300;
    this.vpnRatio = options.vpnRatio ?? 0.15;
    this.duplicateRatio = options.duplicateRatio ?? 0.1;
    this.invalidRatio = options.invalidRatio ?? 0.05;
    this.printRatio = options.printRatio ?? 0.25;
    this.rng = options.rng ?? Math.random;
    this.fleet = buildFleet(options.deviceCount ?? 25, this.rng);
  }

  getDevices(): readonly SimulatedDevice[] {
    return this.fleet;
  }

  nextBatch(eventTime: Date = new Date()): SimulatedEmission[] {
    const isoEventTime = eventTime.toISOString();
    const emissions: SimulatedEmission[] = [];

    for (const device of this.fleet) {
      const roll = this.rng();

      if (roll < this.invalidRatio) {
        emissions.push({
          kind: 'invalid',
          payload: this.createInvalidPayload(device, isoEventTime),
        });
        continue;
      }

      if (
        roll < this.invalidRatio + this.duplicateRatio &&
        this.recentValidEvents.length > 0
      ) {
        const index = Math.floor(this.rng() * this.recentValidEvents.length);
        const duplicate = this.recentValidEvents[index]!;
        emissions.push({
          kind: 'duplicate',
          payload: structuredClone(duplicate),
        });
        continue;
      }

      const isVpn = roll >= this.invalidRatio + this.duplicateRatio &&
        roll < this.invalidRatio + this.duplicateRatio + this.vpnRatio;

      const event = this.createValidEvent(device, isoEventTime, isVpn);
      this.rememberValidEvent(event);
      emissions.push({
        kind: isVpn ? 'vpn' : 'valid',
        payload: event,
      });
    }

    return emissions;
  }

  private createValidEvent(
    device: SimulatedDevice,
    eventTime: string,
    isVpn: boolean,
  ): TelemetryEventInput {
    const ipCountry = isVpn ? this.pickOtherCountry(device.country) : device.country;
    const publicIp = this.generateIp(ipCountry);

    const activeRatio = 0.25 + this.rng() * 0.7;
    const activeSeconds = Math.round(this.intervalSeconds * activeRatio);
    const afkSeconds = this.intervalSeconds - activeSeconds;

    const avg = round1(
      device.cpu.avgMinWatts +
        this.rng() * (device.cpu.avgMaxWatts - device.cpu.avgMinWatts),
    );
    const min = round1(Math.min(device.cpu.minWatts, avg));
    const max = round1(Math.max(device.cpu.maxWatts, avg));

    const printing =
      this.rng() < this.printRatio
        ? [
            {
              printerName:
                device.country.printers[
                  Math.floor(this.rng() * device.country.printers.length)
                ]!,
              colorPages: Math.floor(this.rng() * 6),
              bwPages: 1 + Math.floor(this.rng() * 18),
            },
          ]
        : [];

    return {
      schemaVersion: '1.0',
      eventTime,
      clientId: this.clientId,
      device: {
        id: device.id,
        name: device.name,
        user: device.user,
      },
      locationSignals: {
        publicIp,
        timezone: device.country.timezone,
        locale: device.country.locale,
      },
      activity: {
        intervalSeconds: this.intervalSeconds,
        activeSeconds,
        afkSeconds,
      },
      hardware: {
        cpu: {
          model: device.cpu.model,
          powerWatts: { min, avg, max },
        },
        displays: device.displays.map((display) => ({
          model: display.model,
          inches: display.inches,
          powerWatts: display.powerWatts,
        })),
      },
      printing,
    };
  }

  private createInvalidPayload(device: SimulatedDevice, eventTime: string): unknown {
    const variant = Math.floor(this.rng() * 3);

    if (variant === 0) {
      // Missing mandatory eventTime
      return {
        schemaVersion: '1.0',
        clientId: this.clientId,
        device: { id: device.id, name: device.name, user: device.user },
      };
    }

    if (variant === 1) {
      // Empty mandatory clientId
      return {
        schemaVersion: '1.0',
        eventTime,
        clientId: '',
        device: { id: device.id, name: device.name, user: device.user },
      };
    }

    // Missing mandatory device.user
    return {
      schemaVersion: '1.0',
      eventTime,
      clientId: this.clientId,
      device: { id: device.id, name: device.name },
    };
  }

  private pickOtherCountry(homeCountry: CountryProfile): CountryProfile {
    const others = COUNTRY_PROFILES.filter((country) => country.code !== homeCountry.code);
    return others[Math.floor(this.rng() * others.length)]!;
  }

  private generateIp(country: CountryProfile): string {
    const prefix = country.ipPrefixes[Math.floor(this.rng() * country.ipPrefixes.length)]!;
    const host = 1 + Math.floor(this.rng() * 253);
    return `${prefix}.${host}`;
  }

  private rememberValidEvent(event: TelemetryEventInput): void {
    this.recentValidEvents.push(event);
    if (this.recentValidEvents.length > this.fleet.length) {
      this.recentValidEvents.shift();
    }
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
