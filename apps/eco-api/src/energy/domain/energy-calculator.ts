import type { EmissionFactor } from '@eco-metrics/domain';
import {
  resolveEmissionFactor,
  round4,
} from '../../shared/domain/emission-calculator.js';
import type { DeviceMonthlyMetricRecord } from './ports.js';

export interface ComponentImpact {
  readonly kwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
}

export interface CountryEnergyBreakdown {
  readonly countryCode: string;
  readonly cpuKwh: number;
  readonly displayKwh: number;
  readonly afkKwh: number;
  readonly totalKwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
  readonly factor: {
    readonly gCo2ePerKwh: number;
    readonly mgRadioactivePerKwh: number;
    readonly status: 'provisional' | 'final';
    readonly source: string;
  };
}

export interface ComputedDeviceImpact {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly lastUser: string;
  readonly activeHours: number;
  readonly afkHours: number;
  readonly totalKwh: number;
  readonly kgCo2e: number;
  readonly mgRadioactive: number;
  readonly activeKgCo2e: number;
  readonly afkKgCo2e: number;
  readonly activeMgRadioactive: number;
  readonly afkMgRadioactive: number;
  readonly byComponent: {
    readonly cpu: ComponentImpact;
    readonly displays: ComponentImpact;
    readonly afk: ComponentImpact;
  };
  readonly byCountry: readonly CountryEnergyBreakdown[];
  readonly usesProvisionalFactors: boolean;
}

export function secondsToHours(seconds: number): number {
  return Math.round((Math.max(0, seconds) / 3600) * 100) / 100;
}

export function computeDeviceImpact(
  device: DeviceMonthlyMetricRecord,
  factorMap: ReadonlyMap<string, EmissionFactor>,
): ComputedDeviceImpact {
  let cpuKwh = 0;
  let cpuKgCo2e = 0;
  let cpuMg = 0;

  let displayKwh = 0;
  let displayKgCo2e = 0;
  let displayMg = 0;

  let afkKwh = 0;
  let afkKgCo2e = 0;
  let afkMg = 0;

  let usesProvisionalFactors = false;
  const byCountry: CountryEnergyBreakdown[] = [];

  for (const [rawCountry, energy] of Object.entries(device.byCountry)) {
    const countryCode = rawCountry.toUpperCase();
    const cCpu = energy.cpuKwh ?? 0;
    const cDisplay = energy.displayKwh ?? 0;
    const cAfk = energy.afkKwh ?? 0;
    const cTotal = cCpu + cDisplay + cAfk;

    if (cTotal <= 0) continue;

    const factor = resolveEmissionFactor(countryCode, device.month, factorMap);
    if (factor.status === 'provisional') {
      usesProvisionalFactors = true;
    }

    const kgFactor = factor.gCo2ePerKwh / 1000;
    const mgFactor = factor.mgRadioactivePerKwh;

    cpuKwh += cCpu;
    cpuKgCo2e += cCpu * kgFactor;
    cpuMg += cCpu * mgFactor;

    displayKwh += cDisplay;
    displayKgCo2e += cDisplay * kgFactor;
    displayMg += cDisplay * mgFactor;

    afkKwh += cAfk;
    afkKgCo2e += cAfk * kgFactor;
    afkMg += cAfk * mgFactor;

    byCountry.push({
      countryCode,
      cpuKwh: round4(cCpu),
      displayKwh: round4(cDisplay),
      afkKwh: round4(cAfk),
      totalKwh: round4(cTotal),
      kgCo2e: round4(cTotal * kgFactor),
      mgRadioactive: round4(cTotal * mgFactor),
      factor: {
        gCo2ePerKwh: factor.gCo2ePerKwh,
        mgRadioactivePerKwh: factor.mgRadioactivePerKwh,
        status: factor.status,
        source: factor.source,
      },
    });
  }

  byCountry.sort((a, b) => b.totalKwh - a.totalKwh || a.countryCode.localeCompare(b.countryCode));

  const totalKwh = cpuKwh + displayKwh + afkKwh;
  const totalKgCo2e = cpuKgCo2e + displayKgCo2e + afkKgCo2e;
  const totalMg = cpuMg + displayMg + afkMg;

  return {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    lastUser: device.lastUser,
    activeHours: secondsToHours(device.activeSeconds),
    afkHours: secondsToHours(device.afkSeconds),
    totalKwh: round4(totalKwh),
    kgCo2e: round4(totalKgCo2e),
    mgRadioactive: round4(totalMg),
    activeKgCo2e: round4(cpuKgCo2e + displayKgCo2e),
    afkKgCo2e: round4(afkKgCo2e),
    activeMgRadioactive: round4(cpuMg + displayMg),
    afkMgRadioactive: round4(afkMg),
    byComponent: {
      cpu: {
        kwh: round4(cpuKwh),
        kgCo2e: round4(cpuKgCo2e),
        mgRadioactive: round4(cpuMg),
      },
      displays: {
        kwh: round4(displayKwh),
        kgCo2e: round4(displayKgCo2e),
        mgRadioactive: round4(displayMg),
      },
      afk: {
        kwh: round4(afkKwh),
        kgCo2e: round4(afkKgCo2e),
        mgRadioactive: round4(afkMg),
      },
    },
    byCountry,
    usesProvisionalFactors,
  };
}
