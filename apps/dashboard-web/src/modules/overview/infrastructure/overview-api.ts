import type { OverviewResponse } from '../domain/types';

export interface FetchOverviewParams {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly year: string;
  readonly signal?: AbortSignal;
}

export async function fetchOverview(params: FetchOverviewParams): Promise<OverviewResponse> {
  const url = new URL('/v1/eco/overview', params.baseUrl);
  url.searchParams.set('month', params.month);
  url.searchParams.set('year', params.year);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'X-Client-Id': params.clientId,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });

  if (!response.ok) {
    throw new Error(`Failed to load overview (${response.status})`);
  }

  return (await response.json()) as OverviewResponse;
}
