import type {
  DeviceDetailResponse,
  EnergyRankingSortBy,
  EnergyRankingsResponse,
  EnergySummaryResponse,
} from '../domain/types';

export interface FetchEnergySummaryParams {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly signal?: AbortSignal;
}

export interface FetchEnergyRankingsParams {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly sortBy: EnergyRankingSortBy;
  readonly page: number;
  readonly limit: number;
  readonly signal?: AbortSignal;
}

export interface FetchDeviceDetailParams {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly deviceId: string;
  readonly month: string;
  readonly signal?: AbortSignal;
}

export async function fetchEnergySummary({
  baseUrl,
  clientId,
  month,
  signal,
}: FetchEnergySummaryParams): Promise<EnergySummaryResponse> {
  const url = new URL('/v1/eco/energy/summary', baseUrl);
  url.searchParams.set('month', month);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'x-client-id': clientId },
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load energy summary (${response.status})`);
  }

  return (await response.json()) as EnergySummaryResponse;
}

export async function fetchEnergyRankings({
  baseUrl,
  clientId,
  month,
  sortBy,
  page,
  limit,
  signal,
}: FetchEnergyRankingsParams): Promise<EnergyRankingsResponse> {
  const url = new URL('/v1/eco/energy/rankings', baseUrl);
  url.searchParams.set('month', month);
  url.searchParams.set('sortBy', sortBy);
  url.searchParams.set('page', String(page));
  url.searchParams.set('limit', String(limit));

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'x-client-id': clientId },
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load energy rankings (${response.status})`);
  }

  return (await response.json()) as EnergyRankingsResponse;
}

export async function fetchDeviceDetail({
  baseUrl,
  clientId,
  deviceId,
  month,
  signal,
}: FetchDeviceDetailParams): Promise<DeviceDetailResponse> {
  const url = new URL(`/v1/eco/devices/${encodeURIComponent(deviceId)}`, baseUrl);
  url.searchParams.set('month', month);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'x-client-id': clientId },
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load device details (${response.status})`);
  }

  return (await response.json()) as DeviceDetailResponse;
}
