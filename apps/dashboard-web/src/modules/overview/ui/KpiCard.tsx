'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowRightIcon,
  MinusIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from '@/components/shared/Icons';
import {
  formatCarbon,
  formatTrendPercent,
  formatUnitLabel,
  formatWaste,
} from '../domain/formatters';
import type { KpiMetric } from '../domain/types';

export interface KpiCardProps {
  readonly title: string;
  readonly metric: KpiMetric | null;
  readonly unit: 'kgCO2e' | 'mg';
  readonly loading: boolean;
  readonly icon?: ReactNode;
  readonly accent?: 'primary' | 'secondary' | 'amber';
  readonly href?: string;
  readonly linkLabel?: string;
}

export function KpiCard({
  title,
  metric,
  unit,
  loading,
  icon,
  accent = 'primary',
  href,
  linkLabel = 'View details',
}: KpiCardProps) {
  const direction = metric?.trend.direction ?? 'no-data';

  const badgeStyles =
    direction === 'down'
      ? 'bg-[var(--eco-primary-soft)] text-[var(--eco-primary)] border border-[var(--eco-primary-border)]'
      : direction === 'up'
        ? 'bg-[var(--eco-amber-soft)] text-[var(--eco-amber)] border border-[var(--eco-amber-border)]'
        : 'bg-[var(--eco-surface-muted)] text-[var(--eco-text-muted)] border border-[var(--eco-border)]';

  const iconContainerStyles =
    accent === 'secondary'
      ? 'bg-[var(--eco-secondary-soft)] text-[var(--eco-secondary)]'
      : accent === 'amber'
        ? 'bg-[var(--eco-amber-soft)] text-[var(--eco-amber)]'
        : 'bg-[var(--eco-primary-soft)] text-[var(--eco-primary)]';

  const TrendIcon =
    direction === 'down'
      ? TrendingDownIcon
      : direction === 'up'
        ? TrendingUpIcon
        : MinusIcon;

  const srTrendContext =
    direction === 'down'
      ? 'Reduction compared to previous month (improvement). '
      : direction === 'up'
        ? 'Increase compared to previous month. '
        : 'No comparison baseline. ';

  const cardClasses = href
    ? 'group flex h-full flex-col justify-between rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-5 shadow-2xs transition-all hover:border-[var(--eco-primary-border)] hover:shadow-sm'
    : 'flex h-full flex-col justify-between rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-5 shadow-2xs';

  const body = (
    <>
      <div>
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
            {title}
          </p>
          {icon && (
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconContainerStyles}`}
              aria-hidden="true"
            >
              {icon}
            </span>
          )}
        </div>

        {loading ? (
          <div className="mt-3 space-y-2.5 animate-pulse" aria-busy="true">
            <div className="h-9 w-32 rounded-lg bg-[var(--eco-surface-muted)]" />
            <div className="h-6 w-36 rounded-full bg-[var(--eco-surface-muted)]" />
          </div>
        ) : (
          <>
            <div className="mt-2.5 flex items-baseline gap-2">
              {(() => {
                const scaled = metric
                  ? unit === 'kgCO2e'
                    ? formatCarbon(metric.value)
                    : formatWaste(metric.value)
                  : null;
                return (
                  <>
                    <span
                      className={
                        metric
                          ? 'text-3xl font-bold tracking-tight text-[var(--eco-text)] tabular-nums'
                          : 'text-3xl font-normal tracking-tight text-[var(--eco-text-muted)]'
                      }
                    >
                      {scaled ? scaled.formatted : '—'}
                    </span>
                    <span className="text-xs font-semibold text-[var(--eco-text-muted)]">
                      {scaled ? scaled.unit : formatUnitLabel(unit)}
                    </span>
                  </>
                );
              })()}
            </div>

            <div className="mt-3.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badgeStyles}`}
              >
                <TrendIcon className="h-3.5 w-3.5" />
                <span className="sr-only">{srTrendContext}</span>
                <span>
                  {metric ? formatTrendPercent(metric.trend.deltaPercent) : 'No prior baseline'}
                </span>
              </span>
            </div>
          </>
        )}
      </div>

      {href && (
        <div className="mt-4 flex items-center gap-1.5 border-t border-[var(--eco-border)]/70 pt-3 text-xs font-semibold text-[var(--eco-primary)]">
          <span>{linkLabel}</span>
          <ArrowRightIcon className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </div>
      )}
    </>
  );

  if (href) {
    return (
      <Link href={href} className={cardClasses}>
        {body}
      </Link>
    );
  }

  return <article className={cardClasses}>{body}</article>;
}
