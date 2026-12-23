import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPrintingRankings, fetchPrintingSummary } from './printing-api';

describe('printing-api', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls GET /v1/eco/printing/summary with client header and query params', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ clientId: 'demo-tenant-01', hasData: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await fetchPrintingSummary({
      baseUrl: 'http://localhost:3002',
      clientId: 'demo-tenant-01',
      month: '2026-12',
      year: '2026',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3002/v1/eco/printing/summary?month=2026-12&year=2026',
      expect.objectContaining({
        method: 'GET',
        headers: { 'x-client-id': 'demo-tenant-01' },
      }),
    );
    expect(result.clientId).toBe('demo-tenant-01');
  });

  it('calls GET /v1/eco/printing/rankings with pagination params', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          clientId: 'demo-tenant-01',
          month: '2026-12',
          by: 'printers',
          items: [],
          pagination: { page: 2, limit: 20, total: 42 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    await fetchPrintingRankings({
      baseUrl: 'http://localhost:3002',
      clientId: 'demo-tenant-01',
      month: '2026-12',
      by: 'printers',
      page: 2,
      limit: 20,
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3002/v1/eco/printing/rankings?month=2026-12&by=printers&page=2&limit=20',
      expect.objectContaining({
        method: 'GET',
        headers: { 'x-client-id': 'demo-tenant-01' },
      }),
    );
  });
});
