import { describe, expect, it } from 'vitest';
import { paginateTopItems } from '../../shared/domain/pagination.js';
import type {
  PrinterMonthlyMetricRecord,
  PrinterMonthlyReadRepository,
  UserPrintMonthlyMetricRecord,
  UserPrintMonthlyReadRepository,
} from '../domain/ports.js';
import { PrintingRankingsFinder } from './PrintingRankingsFinder.js';

class InMemoryPrinterRepo implements PrinterMonthlyReadRepository {
  constructor(private readonly docs: readonly PrinterMonthlyMetricRecord[]) {}

  async findTopByMonth(clientId: string, month: string, page: number, limit: number) {
    const filtered = this.docs
      .filter((d) => d.clientId === clientId && d.month === month)
      .sort((a, b) => b.totalPages - a.totalPages);
    const paged = paginateTopItems(filtered, page, limit);
    return { items: paged.items, total: paged.pagination.total };
  }

  async findByLastUser(clientId: string, month: string, lastUser: string) {
    return this.docs.filter(
      (d) => d.clientId === clientId && d.month === month && d.lastUser === lastUser,
    );
  }
}

class InMemoryUserPrintRepo implements UserPrintMonthlyReadRepository {
  constructor(private readonly docs: readonly UserPrintMonthlyMetricRecord[]) {}

  async countByMonth(clientId: string, month: string) {
    return this.docs.filter((d) => d.clientId === clientId && d.month === month).length;
  }

  async findTopByMonth(clientId: string, month: string, page: number, limit: number) {
    const filtered = this.docs
      .filter((d) => d.clientId === clientId && d.month === month)
      .sort((a, b) => b.totalPages - a.totalPages);
    const paged = paginateTopItems(filtered, page, limit);
    return { items: paged.items, total: paged.pagination.total };
  }
}

describe('PrintingRankingsFinder', () => {
  it('returns printers sorted by totalPages with calculated kgCo2e and Top 100 cap', async () => {
    const printers: PrinterMonthlyMetricRecord[] = Array.from({ length: 120 }, (_, i) => ({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      printerNameNormalized: `printer-${i}`,
      printerName: `Printer ${i}`,
      lastUser: `user-${i}`,
      bwPages: i * 10,
      colorPages: i,
      totalPages: i * 11,
    }));

    const finder = new PrintingRankingsFinder(
      new InMemoryPrinterRepo(printers),
      new InMemoryUserPrintRepo([]),
    );

    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      by: 'printers',
      page: 1,
      limit: 2,
    });

    expect(result.pagination).toEqual({ page: 1, limit: 2, total: 100 });
    expect(result.items).toHaveLength(2);
    const first = result.items[0] as { printerName: string; totalPages: number; kgCo2e: number };
    expect(first.printerName).toBe('Printer 119');
    expect(first.totalPages).toBe(119 * 11);
    expect(first.kgCo2e).toBeCloseTo((1190 * 4.5 + 119 * 7.0) / 1000, 4);
  });

  it('returns users sorted by totalPages', async () => {
    const finder = new PrintingRankingsFinder(
      new InMemoryPrinterRepo([]),
      new InMemoryUserPrintRepo([
        { clientId: 'demo-tenant-01', month: '2026-12', deviceUser: 'ana', bwPages: 10, colorPages: 0, totalPages: 10 },
        { clientId: 'demo-tenant-01', month: '2026-12', deviceUser: 'luis', bwPages: 50, colorPages: 10, totalPages: 60 },
      ]),
    );

    const result = await finder.find({
      clientId: 'demo-tenant-01',
      month: '2026-12',
      by: 'users',
      page: 1,
      limit: 20,
    });

    expect(result.by).toBe('users');
    expect(result.pagination.total).toBe(2);
    expect((result.items[0] as { deviceUser: string }).deviceUser).toBe('luis');
  });
});
