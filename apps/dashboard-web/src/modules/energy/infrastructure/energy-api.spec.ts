import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchDeviceDetail, fetchEnergyRankings, fetchEnergySummary } from './energy-api';

describe('energy-api', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls GET /v1/eco/energy/summary', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ clientId: 'demo-tenant-01', month: '2026-12' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await fetchEnergySummary({
      baseUrl: 'http://localhost:3002',
      clientId: 'demo-tenant-01',
      month: '2026-12',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3002/v1/eco/energy/summary?month=2026-12',
      expect.objectContaining({
        method: 'GET',
        headers: { 'x-client-id': 'demo-tenant-01' },
      }),
    );
  });

  it('calls GET /v1/eco/energy/rankings with sortBy and pagination', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [], pagination: { page: 1, limit: 10, total: 0 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await fetchEnergyRankings({
      baseUrl: 'http://localhost:3002',
      clientId: 'demo-tenant-01',
      month: '2026-12',
      sortBy: 'activeRadioactive',
      page: 1,
      limit: 10,
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3002/v1/eco/energy/rankings?month=2026-12&sortBy=activeRadioactive&page=1&limit=10',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('calls GET /v1/eco/devices/:deviceId with encoded id', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ deviceId: 'dev/01' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await fetchDeviceDetail({
      baseUrl: 'http://localhost:3002',
      clientId: 'demo-tenant-01',
      deviceId: 'dev/01',
      month: '2026-12',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3002/v1/eco/devices/dev%2F01?month=2026-12',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});
