import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOverview } from './overview-api';

describe('fetchOverview', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls GET /v1/eco/overview with client header and query parameters', async () => {
    const mockResponse = {
      clientId: 'demo-tenant-01',
      month: '2026-12',
      year: '2026',
      kpis: {
        totalKgCo2e: {
          value: 10,
          unit: 'kgCO2e',
          trend: { currentDailyRate: 1, previousDailyRate: 1, deltaPercent: 0, direction: 'flat' },
        },
        printingKgCo2e: {
          value: 2,
          unit: 'kgCO2e',
          trend: { currentDailyRate: 0.2, previousDailyRate: 0.2, deltaPercent: 0, direction: 'flat' },
        },
        energyKgCo2e: {
          value: 8,
          unit: 'kgCO2e',
          trend: { currentDailyRate: 0.8, previousDailyRate: 0.8, deltaPercent: 0, direction: 'flat' },
        },
        mgRadioactive: {
          value: 4,
          unit: 'mg',
          trend: { currentDailyRate: 0.4, previousDailyRate: 0.4, deltaPercent: 0, direction: 'flat' },
        },
      },
      dataFreshness: { hasData: true, countries: ['ES'], usesProvisionalFactors: false },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchOverview({
      baseUrl: 'http://localhost:3002',
      clientId: 'demo-tenant-01',
      month: '2026-12',
      year: '2026',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3002/v1/eco/overview?month=2026-12&year=2026',
      expect.objectContaining({
        method: 'GET',
        headers: { 'X-Client-Id': 'demo-tenant-01' },
      }),
    );
    expect(data.kpis.totalKgCo2e.value).toBe(10);
  });

  it('throws when API returns a non-OK status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await expect(
      fetchOverview({
        baseUrl: 'http://localhost:3002',
        clientId: 'demo-tenant-01',
        month: '2026-12',
        year: '2026',
      }),
    ).rejects.toThrow('Failed to load overview (500)');
  });
});
