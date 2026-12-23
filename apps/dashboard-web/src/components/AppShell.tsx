'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

export interface AppShellProps {
  readonly tenantId: string;
  readonly month: string; // YYYY-MM
  readonly year: string; // YYYY
  readonly onMonthChange: (month: string) => void;
  readonly onYearChange: (year: string) => void;
  readonly children: ReactNode;
}

const MONTH_OPTIONS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
] as const;

const YEAR_OPTIONS = ['2024', '2025', '2026', '2027'] as const;

export function AppShell({
  tenantId,
  month,
  year,
  onMonthChange,
  onYearChange,
  children,
}: AppShellProps) {
  const monthPart = month.slice(5, 7) || '01';

  return (
    <div className="min-h-screen bg-[var(--eco-bg)] text-[var(--eco-text)]">
      <header className="border-b border-[var(--eco-border)] bg-[var(--eco-surface)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--eco-primary)] text-sm font-bold text-white"
              aria-hidden="true"
            >
              E
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-[var(--eco-text)]">
                Eco Metrics
              </h1>
              <p className="text-xs text-[var(--eco-text-muted)]">Dashboard</p>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="flex items-center gap-1">
            <Link
              href="/overview"
              className="rounded-lg bg-[var(--eco-primary-soft)] px-3.5 py-2 text-sm font-medium text-[var(--eco-primary)] transition-colors"
              aria-current="page"
            >
              Overview
            </Link>
            <button
              type="button"
              disabled
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-[var(--eco-text-muted)] opacity-60"
            >
              Printed Copies
              <span className="rounded bg-[var(--eco-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                Soon
              </span>
            </button>
            <button
              type="button"
              disabled
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-[var(--eco-text-muted)] opacity-60"
            >
              Energy
              <span className="rounded bg-[var(--eco-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                Soon
              </span>
            </button>
          </nav>

          <div className="flex items-center gap-3">
            <span className="rounded-full border border-[var(--eco-border)] bg-[var(--eco-surface-muted)] px-3 py-1 text-xs font-medium text-[var(--eco-text-muted)]">
              Tenant: <strong className="font-semibold text-[var(--eco-text)]">{tenantId}</strong>
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--eco-text)]">
              Overview
            </h2>
            <p className="mt-1 text-sm text-[var(--eco-text-muted)]">
              Combined carbon footprint and radioactive waste across energy use and printing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--eco-text-muted)]">
              Month
              <select
                value={monthPart}
                onChange={(event) => onMonthChange(`${year}-${event.target.value}`)}
                className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface)] px-3 py-2 text-sm font-medium text-[var(--eco-text)] shadow-xs focus:border-[var(--eco-primary)] focus:outline-none"
              >
                {MONTH_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--eco-text-muted)]">
              Year
              <select
                value={year}
                onChange={(event) => {
                  const nextYear = event.target.value;
                  onYearChange(nextYear);
                  onMonthChange(`${nextYear}-${monthPart}`);
                }}
                className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface)] px-3 py-2 text-sm font-medium text-[var(--eco-text)] shadow-xs focus:border-[var(--eco-primary)] focus:outline-none"
              >
                {YEAR_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="space-y-6">{children}</div>
      </main>
    </div>
  );
}
