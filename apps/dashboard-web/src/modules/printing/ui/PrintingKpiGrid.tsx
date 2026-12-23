'use client';

import {
  formatInteger,
  formatMetricValue,
  formatTrendPercent,
} from '@/components/shared/formatters';
import type { PrintingKpiValue, PrintingSummaryResponse } from '../domain/types';

export interface PrintingKpiGridProps {
  readonly kpis: PrintingSummaryResponse['kpis'] | null;
  readonly loading: boolean;
}

interface PrintingCardProps {
  readonly title: string;
  readonly metric: PrintingKpiValue | null;
  readonly unitLabel: string;
  readonly subtext?: string;
  readonly loading: boolean;
  readonly formatValue?: (val: number) => string;
}

function PrintingKpiCard({
  title,
  metric,
  unitLabel,
  subtext,
  loading,
  formatValue = (v) => formatMetricValue(v),
}: PrintingCardProps) {
  const direction = metric?.trend.direction ?? 'no-data';

  const badgeStyles =
    direction === 'down'
      ? 'bg-[var(--eco-primary-soft)] text-[var(--eco-primary)]'
      : direction === 'up'
        ? 'bg-[var(--eco-amber-soft)] text-[var(--eco-amber)]'
        : 'bg-[var(--eco-surface-muted)] text-[var(--eco-text-muted)]';

  const arrow = direction === 'down' ? '↓' : direction === 'up' ? '↑' : '→';

  return (
    <article className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-5 shadow-xs transition-shadow hover:shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--eco-text-muted)]">
        {title}
      </p>

      {loading ? (
        <div className="mt-3 space-y-2.5 animate-pulse" aria-busy="true">
          <div className="h-8 w-28 rounded bg-[var(--eco-surface-muted)]" />
          <div className="h-4 w-40 rounded bg-[var(--eco-surface-muted)]" />
          <div className="h-5 w-36 rounded-full bg-[var(--eco-surface-muted)]" />
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-[var(--eco-text)]">
              {metric ? formatValue(metric.value) : '—'}
            </span>
            <span className="text-xs font-medium text-[var(--eco-text-muted)]">{unitLabel}</span>
          </div>

          {subtext && (
            <p className="mt-1.5 text-xs text-[var(--eco-text-muted)]">{subtext}</p>
          )}

          <div className="mt-3">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeStyles}`}
            >
              {direction !== 'no-data' && <span aria-hidden="true">{arrow}</span>}
              {metric ? formatTrendPercent(metric.trend.deltaPercent) : 'No prior baseline'}
            </span>
          </div>
        </>
      )}
    </article>
  );
}

export function PrintingKpiGrid({ kpis, loading }: PrintingKpiGridProps) {
  const splitSubtext = kpis
    ? `${formatInteger(kpis.bwPages)} B&W · ${formatInteger(kpis.colorPages)} Color`
    : undefined;
  const usersSubtext = kpis
    ? `Across ${formatInteger(kpis.activeUsers)} active printing users`
    : undefined;

  return (
    <section
      aria-label="Printing key performance indicators"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <PrintingKpiCard
        title="Total Printed Pages"
        metric={kpis?.totalPages ?? null}
        unitLabel="pages"
        subtext={splitSubtext}
        loading={loading}
        formatValue={(v) => formatInteger(v)}
      />
      <PrintingKpiCard
        title="Printing Footprint"
        metric={kpis?.kgCo2e ?? null}
        unitLabel="kgCO₂e"
        subtext="4.5 g B&W · 7.0 g Color per A4 page"
        loading={loading}
      />
      <PrintingKpiCard
        title="Average per User"
        metric={kpis?.avgPagesPerUser ?? null}
        unitLabel="pages / user"
        subtext={usersSubtext}
        loading={loading}
      />
    </section>
  );
}
