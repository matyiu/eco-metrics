import { describe, expect, it } from 'vitest';
import type {
  TenantDailyMetricRecord,
  TenantDailyReadRepository,
} from '../../shared/domain/ports.js';
import type {
  RankedQueryResult,
  UserPrintMonthlyMetricRecord,
  UserPrintMonthlyReadRepository,
} from '../domain/ports.js';
import { PrintingSummaryFinder } from './PrintingSummaryFinder.js';

class InMemoryTenantDailyReadRepo implements TenantDailyReadRepository {
  constructor(private readonly records: readonly TenantDailyMetricRecord[]) {}

  async findByMonths(
    clientId: string,
    months: readonly string[],
  ): Promise<readonly TenantDailyMetricRecord[]> {
    const allowed = new Set(months);
    return this.records.filter((r) => r.clientId === clientId && allowed.has(r.month));
  }
}

class InMemoryUserPrintReadRepo implements UserPrintMonthlyReadRepository {
  constructor(private readonly counts: Readonly<Record<string, number>>) {}

  async countByMonth(_clientId: string, month: string): Promise<number> {
    return this.counts[month] ?? 0;
  }

  async findTopByMonth(): Promise<RankedQueryResult<UserPrintMonthlyMetricRecord>> {
    return { items: [], total: 0 };
  }
}

describe('PrintingSummaryFinder', () => {
  it('computes printing KPIs, B&W vs color footprint, avg per user, and 12-month series', async () => {
    const finder = new PrintingSummaryFinder(
      new InMemoryTenantDailyReadRepo([
        {
          clientId: 'demo-tenant-01',
          date: '2026-11-12',
          month: '2026-11',
          kwhByCountry: {},
          printing: { bwPages: 1000, colorPages: 200, totalPages: 1200 }, // 4.5 + 1.4 = 5.9 kg
        },
        {
          clientId: 'demo-tenant-01',
          date: '2026-12-03',
          month: '2026-12',
          kwhByCountry: {},
          printing: { bwPages: 200, colorPages: 100, totalPages: 300 }, // 0.9 + 0.7 = 1.6 kg
        },
      ]),
      new InMemoryUserPrintReadRepo({ '2026-11': 10, '2026-12': 5 }),
    );

    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      year: '2026',
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(result.hasData).toBe(true);
    expect(result.kpis.totalPages.value).toBe(300);
    expect(result.kpis.bwPages).toBe(200);
    expect(result.kpis.colorPages).toBe(100);
    expect(result.kpis.kgCo2e.value).toBeCloseTo(1.6, 4);
    expect(result.kpis.activeUsers).toBe(5);
    expect(result.kpis.avgPagesPerUser.value).toBe(60);
    expect(result.monthlySeries).toHaveLength(12);
    expect(result.monthlySeries[10]?.totalPages).toBe(1200);
    expect(result.monthlySeries[11]?.kgCo2e).toBeCloseTo(1.6, 4);
    expect(result.contextualMessage.tip.tone).toBe('positive'); // 0.16/day vs 0.1967/day
  });

  it('handles zero active users and empty printing records gracefully', async () => {
    const finder = new PrintingSummaryFinder(
      new InMemoryTenantDailyReadRepo([]),
      new InMemoryUserPrintReadRepo({}),
    );

    const result = await finder.find({
      clientId: 'empty-tenant',
      month: '2026-12',
      year: '2026',
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(result.hasData).toBe(false);
    expect(result.kpis.totalPages.value).toBe(0);
    expect(result.kpis.avgPagesPerUser.value).toBe(0);
    expect(result.kpis.kgCo2e.trend.direction).toBe('no-data');
    expect(result.contextualMessage.tip.tone).toBe('neutral');
  });
});
