import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { DisplaySpec } from '@eco-metrics/domain';
import {
  PRINTER_MONTHLY_READ_REPOSITORY,
  type PrinterMonthlyReadRepository,
} from '../../printing/domain/ports.js';
import {
  buildEmissionFactorMap,
  calculatePrintingKgCo2e,
} from '../../shared/domain/emission-calculator.js';
import {
  EMISSION_FACTOR_READ_REPOSITORY,
  type EmissionFactorReadRepository,
} from '../../shared/domain/ports.js';
import {
  computeDeviceImpact,
  type ComponentImpact,
  type CountryEnergyBreakdown,
} from '../domain/energy-calculator.js';
import {
  DEVICE_MONTHLY_READ_REPOSITORY,
  type DeviceMonthlyReadRepository,
} from '../domain/ports.js';

export interface DeviceDetailQuery {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly deviceId: string;
}

export interface DeviceAssociatedPrinter {
  readonly printerName: string;
  readonly bwPages: number;
  readonly colorPages: number;
  readonly totalPages: number;
  readonly kgCo2e: number;
}

export interface DeviceDetailResponse {
  readonly clientId: string;
  readonly month: string;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly lastUser: string;
  readonly displays: readonly DisplaySpec[];
  readonly activeHours: number;
  readonly afkHours: number;
  readonly totals: {
    readonly totalKwh: number;
    readonly kgCo2e: number;
    readonly mgRadioactive: number;
  };
  readonly byComponent: {
    readonly cpu: ComponentImpact;
    readonly displays: ComponentImpact;
    readonly afk: ComponentImpact;
  };
  readonly byCountry: readonly CountryEnergyBreakdown[];
  readonly associatedPrinters: readonly DeviceAssociatedPrinter[];
  readonly usesProvisionalFactors: boolean;
}

@Injectable()
export class DeviceDetailFinder {
  constructor(
    @Inject(DEVICE_MONTHLY_READ_REPOSITORY)
    private readonly deviceRepo: DeviceMonthlyReadRepository,
    @Inject(EMISSION_FACTOR_READ_REPOSITORY)
    private readonly factorRepo: EmissionFactorReadRepository,
    @Inject(PRINTER_MONTHLY_READ_REPOSITORY)
    private readonly printerRepo: PrinterMonthlyReadRepository,
  ) {}

  async find(query: DeviceDetailQuery): Promise<DeviceDetailResponse> {
    const device = await this.deviceRepo.findByDeviceId(
      query.clientId,
      query.month,
      query.deviceId,
    );
    if (!device) {
      throw new NotFoundException(
        `Device "${query.deviceId}" not found for month ${query.month}`,
      );
    }

    const countryCodes = Object.keys(device.byCountry).map((c) => c.toUpperCase());
    const [factors, printers] = await Promise.all([
      countryCodes.length > 0
        ? this.factorRepo.findByCountriesAndMonths(countryCodes, [query.month])
        : Promise.resolve([]),
      this.printerRepo.findByLastUser(query.clientId, query.month, device.lastUser),
    ]);

    const factorMap = buildEmissionFactorMap(factors);
    const impact = computeDeviceImpact(device, factorMap);

    const associatedPrinters: DeviceAssociatedPrinter[] = printers.map((p) => ({
      printerName: p.printerName,
      bwPages: p.bwPages,
      colorPages: p.colorPages,
      totalPages: p.totalPages,
      kgCo2e: calculatePrintingKgCo2e(p.bwPages, p.colorPages),
    }));

    return {
      clientId: query.clientId,
      month: query.month,
      deviceId: impact.deviceId,
      deviceName: impact.deviceName,
      lastUser: impact.lastUser,
      displays: device.displays,
      activeHours: impact.activeHours,
      afkHours: impact.afkHours,
      totals: {
        totalKwh: impact.totalKwh,
        kgCo2e: impact.kgCo2e,
        mgRadioactive: impact.mgRadioactive,
      },
      byComponent: impact.byComponent,
      byCountry: impact.byCountry,
      associatedPrinters,
      usesProvisionalFactors: impact.usesProvisionalFactors,
    };
  }
}
