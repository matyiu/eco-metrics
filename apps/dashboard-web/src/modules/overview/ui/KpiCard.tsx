'use client';

import {
  formatMetricValue,
  formatTrendPercent,
  formatUnitLabel,
} from '../domain/formatters';
import type { KpiMetric } from '../domain/types';

export interface KpiCardProps {
  readonly title: string;
  readonly metric: KpiMetric | null;
  readonly unit: 'kgCO2e' | 'mg';
  readonly loading: boolean;
}

export function KpiCard({ title, metric, unit, loading }: KpiCardProps) {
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
          <div className="h-5 w-36 rounded-full bg-[var(--eco-surface-muted)]" />
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-[var(--eco-text)]">
              {metric ? formatMetricValue(metric.value) : '—'}
            </span>
            <span className="text-xs font-medium text-[var(--eco-text-muted)]">
              {formatUnitLabel(unit)}
            </span>
          </div>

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
