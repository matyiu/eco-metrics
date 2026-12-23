import type { EmissionFactor } from '../emission-factors.js';
import type { EnergyDelta } from './hot-store.port.js';

export interface DisplaySpec {
  readonly model?: string | null;
  readonly inches?: number | null;
  readonly powerWatts?: number | null;
}

export interface DeviceMonthlyConsolidationDelta {
  readonly clientId: string;
  readonly month: string;
  readonly deviceId: string;
  readonly deviceName?: string;
  readonly lastUser?: string;
  readonly displays?: readonly DisplaySpec[];
  readonly activeSeconds: number;
  readonly afkSeconds: number;
  readonly byCountry: Readonly<Record<string, EnergyDelta>>;
}

export interface TenantDailyConsolidationDelta {
  readonly clientId: string;
  readonly date: string;
  readonly month: string;
  readonly kwhByCountry: Readonly<Record<string, EnergyDelta>>;
  readonly colorPages: number;
  readonly bwPages: number;
}

export interface PrinterMonthlyConsolidationDelta {
  readonly clientId: string;
  readonly month: string;
  readonly printerNameNormalized: string;
  readonly printerName?: string;
  readonly lastUser?: string;
  readonly colorPages: number;
  readonly bwPages: number;
}

export interface UserPrintMonthlyConsolidationDelta {
  readonly clientId: string;
  readonly month: string;
  readonly deviceUser: string;
  readonly colorPages: number;
  readonly bwPages: number;
}

export interface EmissionFactorUpsertResult {
  readonly upserted: number;
  readonly skippedFinal: number;
}

export interface PrimaryDbPort {
  ensureIndexes(): Promise<void>;
  seedEmissionFactors(factors: readonly EmissionFactor[]): Promise<void>;
  upsertEmissionFactors(factors: readonly EmissionFactor[]): Promise<EmissionFactorUpsertResult>;
  finalizeEmissionFactorsForMonth(month: string): Promise<number>;
  applyDeviceMonthlyDelta(delta: DeviceMonthlyConsolidationDelta): Promise<void>;
  applyTenantDailyDelta(delta: TenantDailyConsolidationDelta): Promise<void>;
  applyPrinterMonthlyDelta(delta: PrinterMonthlyConsolidationDelta): Promise<void>;
  applyUserPrintMonthlyDelta(delta: UserPrintMonthlyConsolidationDelta): Promise<void>;
  close(): Promise<void>;
}
