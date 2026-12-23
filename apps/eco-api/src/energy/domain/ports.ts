import type { DisplaySpec, EnergyDelta } from '@eco-metrics/domain';

export interface DeviceMonthlyMetricRecord {
  readonly clientId: string;
  readonly month: string;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly lastUser: string;
  readonly activeSeconds: number;
  readonly afkSeconds: number;
  readonly displays: readonly DisplaySpec[];
  readonly byCountry: Readonly<Record<string, Partial<EnergyDelta>>>;
}

export const DEVICE_MONTHLY_READ_REPOSITORY = Symbol('DEVICE_MONTHLY_READ_REPOSITORY');

export interface DeviceMonthlyReadRepository {
  countByMonth(clientId: string, month: string): Promise<number>;
  findAllByMonth(
    clientId: string,
    month: string,
  ): Promise<readonly DeviceMonthlyMetricRecord[]>;
  findByDeviceId(
    clientId: string,
    month: string,
    deviceId: string,
  ): Promise<DeviceMonthlyMetricRecord | null>;
}
