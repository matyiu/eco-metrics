import type { PrintingRankingsResponse, PrintingSummaryResponse } from '../domain/types';

export interface FetchPrintingSummaryParams {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly year: string;
  readonly signal?: AbortSignal;
}

export interface FetchPrintingRankingsParams {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly by: 'printers' | 'users';
  readonly page: number;
  readonly limit: number;
  readonly signal?: AbortSignal;
}

export async function fetchPrintingSummary({
  baseUrl,
  clientId,
  month,
  year,
  signal,
}: FetchPrintingSummaryParams): Promise<PrintingSummaryResponse> {
  const url = new URL('/v1/eco/printing/summary', baseUrl);
  url.searchParams.set('month', month);
  url.searchParams.set('year', year);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'x-client-id': clientId },
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load printing summary (${response.status})`);
  }

  return (await response.json()) as PrintingSummaryResponse;
}

export async function fetchPrintingRankings({
  baseUrl,
  clientId,
  month,
  by,
  page,
  limit,
  signal,
}: FetchPrintingRankingsParams): Promise<PrintingRankingsResponse> {
  const url = new URL('/v1/eco/printing/rankings', baseUrl);
  url.searchParams.set('month', month);
  url.searchParams.set('by', by);
  url.searchParams.set('page', String(page));
  url.searchParams.set('limit', String(limit));

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'x-client-id': clientId },
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load printing rankings (${response.status})`);
  }

  return (await response.json()) as PrintingRankingsResponse;
}
