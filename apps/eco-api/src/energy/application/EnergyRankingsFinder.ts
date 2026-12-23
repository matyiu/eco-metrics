import { Inject, Injectable } from '@nestjs/common';
import { buildEmissionFactorMap } from '../../shared/domain/emission-calculator.js';
import { paginateTopItems, type PaginationMeta } from '../../shared/domain/pagination.js';
import {
  EMISSION_FACTOR_READ_REPOSITORY,
  type EmissionFactorReadRepository,
} from '../../shared/domain/ports.js';
import { computeDeviceImpact } from '../domain/energy-calculator.js';
import {
  DEVICE_MONTHLY_READ_REPOSITORY,
  type DeviceMonthlyReadRepository,
} from '../domain/ports.js';

export const ENERGY_RANKING_SORT_BY = [
  'co2',
  'radioactive',
  'activeCo2',
  'afkCo2',
  'activeRadioactive',
  'afkRadioactive',
  'kwh',
  'activeHours',
  'afkHours',
] as const;

export type EnergyRankingSortBy = (typeof ENERGY_RANKING_SORT_BY)[number];

export interface EnergyRankingsQuery {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly sortBy: EnergyRankingSortBy;
  readonly page: number;
  readonly limit: number;
}

export interface EnergyRankingItem {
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
}

export interface EnergyRankingsResponse {
  readonly clientId: string;
  readonly month: string;
  readonly sortBy: EnergyRankingSortBy;
  readonly items: readonly EnergyRankingItem[];
  readonly pagination: PaginationMeta;
}

function getSortValue(item: EnergyRankingItem, sortBy: EnergyRankingSortBy): number {
  switch (sortBy) {
    case 'co2':
      return item.kgCo2e;
    case 'radioactive':
      return item.mgRadioactive;
    case 'activeCo2':
      return item.activeKgCo2e;
    case 'afkCo2':
      return item.afkKgCo2e;
    case 'activeRadioactive':
      return item.activeMgRadioactive;
    case 'afkRadioactive':
      return item.afkMgRadioactive;
    case 'kwh':
      return item.totalKwh;
    case 'activeHours':
      return item.activeHours;
    case 'afkHours':
      return item.afkHours;
  }
}

@Injectable()
export class EnergyRankingsFinder {
  constructor(
    @Inject(DEVICE_MONTHLY_READ_REPOSITORY)
    private readonly deviceRepo: DeviceMonthlyReadRepository,
    @Inject(EMISSION_FACTOR_READ_REPOSITORY)
    private readonly factorRepo: EmissionFactorReadRepository,
  ) {}

  async find(query: EnergyRankingsQuery): Promise<EnergyRankingsResponse> {
    const devices = await this.deviceRepo.findAllByMonth(query.clientId, query.month);
    if (devices.length === 0) {
      return {
        clientId: query.clientId,
        month: query.month,
        sortBy: query.sortBy,
        items: [],
        pagination: { page: query.page, limit: query.limit, total: 0 },
      };
    }

    const countryCodes = new Set<string>();
    for (const device of devices) {
      for (const country of Object.keys(device.byCountry)) {
        countryCodes.add(country.toUpperCase());
      }
    }

    const factors =
      countryCodes.size > 0
        ? await this.factorRepo.findByCountriesAndMonths([...countryCodes], [query.month])
        : [];
    const factorMap = buildEmissionFactorMap(factors);

    const computed: EnergyRankingItem[] = devices.map((device) => {
      const impact = computeDeviceImpact(device, factorMap);
      return {
        deviceId: impact.deviceId,
        deviceName: impact.deviceName,
        lastUser: impact.lastUser,
        activeHours: impact.activeHours,
        afkHours: impact.afkHours,
        totalKwh: impact.totalKwh,
        kgCo2e: impact.kgCo2e,
        mgRadioactive: impact.mgRadioactive,
        activeKgCo2e: impact.activeKgCo2e,
        afkKgCo2e: impact.afkKgCo2e,
        activeMgRadioactive: impact.activeMgRadioactive,
        afkMgRadioactive: impact.afkMgRadioactive,
      };
    });

    computed.sort((a, b) => {
      const diff = getSortValue(b, query.sortBy) - getSortValue(a, query.sortBy);
      if (diff !== 0) return diff;
      return a.deviceId.localeCompare(b.deviceId);
    });

    const paged = paginateTopItems(computed, query.page, query.limit);
    return {
      clientId: query.clientId,
      month: query.month,
      sortBy: query.sortBy,
      items: paged.items,
      pagination: paged.pagination,
    };
  }
}
