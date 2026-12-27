'use client';

import { PaginationControls } from '@/components/shared/PaginationControls';
import {
  formatCarbon,
  formatInteger,
  resolveCarbonUnit,
} from '@/components/shared/formatters';
import type {
  PrinterRankingItem,
  PrintingRankingsResponse,
  UserPrintRankingItem,
} from '../domain/types';

export interface PrintingRankingsTableProps {
  readonly by: 'printers' | 'users';
  readonly onByChange: (nextBy: 'printers' | 'users') => void;
  readonly data: PrintingRankingsResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly page: number;
  readonly limit: number;
  readonly onPageChange: (nextPage: number) => void;
}

export function PrintingRankingsTable({
  by,
  onByChange,
  data,
  loading,
  error,
  page,
  limit,
  onPageChange,
}: PrintingRankingsTableProps) {
  const items = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const maxCarbonKg = Math.max(0, ...items.map((item) => Math.abs(item.kgCo2e)));
  const carbonUnit = resolveCarbonUnit(maxCarbonKg);

  return (
    <section
      aria-label="Top 100 printing rankings"
      className="rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--eco-border)] px-6 py-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--eco-text)]">Top 100 Rankings</h2>
          <p className="mt-0.5 text-xs text-[var(--eco-text-muted)]">
            Highest printing volume ordered by total pages
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Ranking category"
          className="inline-flex rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-muted)] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={by === 'printers'}
            onClick={() => onByChange('printers')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              by === 'printers'
                ? 'bg-[var(--eco-surface)] text-[var(--eco-primary)] shadow-2xs'
                : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
            }`}
          >
            Printers
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={by === 'users'}
            onClick={() => onByChange('users')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              by === 'users'
                ? 'bg-[var(--eco-surface)] text-[var(--eco-primary)] shadow-2xs'
                : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
            }`}
          >
            Users
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="m-4 rounded-xl border border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] px-4 py-2.5 text-sm font-medium text-[var(--eco-amber)]"
        >
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--eco-border)] bg-[var(--eco-surface-muted)]/70 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
            <tr>
              <th scope="col" className="w-12 px-4 py-3 text-right">
                #
              </th>
              <th scope="col" className="px-4 py-3">
                {by === 'printers' ? 'Printer' : 'User'}
              </th>
              {by === 'printers' && (
                <th scope="col" className="px-4 py-3">
                  Last User
                </th>
              )}
              <th scope="col" className="px-4 py-3 text-right">
                B&amp;W
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Color
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Total Pages
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Footprint ({carbonUnit})
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--eco-border)]">
            {loading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  <td colSpan={by === 'printers' ? 7 : 6} className="px-4 py-3.5">
                    <div className="h-4 w-full rounded bg-[var(--eco-surface-muted)]" />
                  </td>
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={by === 'printers' ? 7 : 6}
                  className="px-4 py-10 text-center text-sm text-[var(--eco-text-muted)]"
                >
                  No {by === 'printers' ? 'printer' : 'user'} activity recorded for this month.
                </td>
              </tr>
            ) : by === 'printers' ? (
              (items as readonly PrinterRankingItem[]).map((item, idx) => (
                <tr
                  key={`${item.printerName}-${idx}`}
                  className="transition-colors hover:bg-[var(--eco-surface-subtle)]"
                >
                  <td className="px-4 py-3 text-right text-xs text-[var(--eco-text-muted)] tabular-nums">
                    {(page - 1) * limit + idx + 1}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--eco-text)]">
                    {item.printerName}
                  </td>
                  <td className="px-4 py-3 text-[var(--eco-text-secondary)]">{item.lastUser}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatInteger(item.bwPages)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatInteger(item.colorPages)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">
                    {formatInteger(item.totalPages)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatCarbon(item.kgCo2e, { unit: carbonUnit }).formatted}
                  </td>
                </tr>
              ))
            ) : (
              (items as readonly UserPrintRankingItem[]).map((item, idx) => (
                <tr
                  key={`${item.deviceUser}-${idx}`}
                  className="transition-colors hover:bg-[var(--eco-surface-subtle)]"
                >
                  <td className="px-4 py-3 text-right text-xs text-[var(--eco-text-muted)] tabular-nums">
                    {(page - 1) * limit + idx + 1}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--eco-text)]">
                    {item.deviceUser}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatInteger(item.bwPages)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatInteger(item.colorPages)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">
                    {formatInteger(item.totalPages)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatCarbon(item.kgCo2e, { unit: carbonUnit }).formatted}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationControls
        page={page}
        limit={limit}
        total={total}
        onPageChange={onPageChange}
        loading={loading}
      />
    </section>
  );
}
