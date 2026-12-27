'use client';

import type { ReactNode } from 'react';
import {
  AlertTriangleIcon,
  GlobeIcon,
  MinusIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  UsersIcon,
  ZapIcon,
} from '@/components/shared/Icons';
import {
  formatCarbon,
  formatEnergy,
  formatInteger,
  formatTrendPercent,
  formatWaste,
} from '@/components/shared/formatters';
import type {
  EnergyKpiValue,
  EnergyMetricMode,
  EnergySummaryResponse,
} from '../domain/types';

export interface EnergyKpiGridProps {
  readonly mode: EnergyMetricMode;
  readonly kpis: EnergySummaryResponse['kpis'] | null;
  readonly loading: boolean;
}

interface BreakdownItem {
  readonly label: string;
  readonly value: string;
}

interface EnergyCardProps {
  readonly title: string;
  readonly metric: EnergyKpiValue | null;
  readonly unitLabel: string;
  readonly subtext?: string;
  readonly breakdown?: readonly BreakdownItem[];
  readonly loading: boolean;
  readonly icon: ReactNode;
  readonly accent?: 'primary' | 'amber' | 'secondary';
  readonly formatValue?: (val: number) => string;
}

function EnergyKpiCard({
  title,
  metric,
  unitLabel,
  subtext,
  breakdown,
  loading,
  icon,
  accent = 'primary',
  formatValue = (v) => String(v),
}: EnergyCardProps) {
  const direction = metric?.trend.direction ?? 'no-data';

  const badgeStyles =
    direction === 'down'
      ? 'bg-[var(--eco-primary-soft)] text-[var(--eco-primary)] border border-[var(--eco-primary-border)]'
      : direction === 'up'
        ? 'bg-[var(--eco-amber-soft)] text-[var(--eco-amber)] border border-[var(--eco-amber-border)]'
        : 'bg-[var(--eco-surface-muted)] text-[var(--eco-text-muted)] border border-[var(--eco-border)]';

  const iconContainerStyles =
    accent === 'amber'
      ? 'bg-[var(--eco-amber-soft)] text-[var(--eco-amber)]'
      : accent === 'secondary'
        ? 'bg-[var(--eco-secondary-soft)] text-[var(--eco-secondary)]'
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

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-6 shadow-2xs">
      <div>
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--eco-text-muted)]">
            {title}
          </p>
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconContainerStyles}`}
            aria-hidden="true"
          >
            {icon}
          </span>
        </div>

        {loading ? (
          <div className="mt-4 space-y-3 animate-pulse" aria-busy="true">
            <div className="h-9 w-28 rounded-lg bg-[var(--eco-surface-muted)]" />
            <div className="h-12 w-full rounded-xl bg-[var(--eco-surface-muted)]" />
            <div className="h-6 w-36 rounded-full bg-[var(--eco-surface-muted)]" />
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-baseline gap-2">
              <span
                className={
                  metric
                    ? 'text-[32px] font-bold leading-tight tracking-tight text-[var(--eco-text)] tabular-nums'
                    : 'text-[32px] font-normal leading-tight tracking-tight text-[var(--eco-text-muted)]'
                }
              >
                {metric ? formatValue(metric.value) : '—'}
              </span>
              <span className="text-[13px] font-medium text-[var(--eco-text-muted)]">
                {unitLabel}
              </span>
            </div>

            {subtext && (
              <p className="mt-2.5 text-[13px] leading-relaxed text-[var(--eco-text-secondary)] tabular-nums">
                {subtext}
              </p>
            )}

            {breakdown && breakdown.length > 0 && (
              <dl className="mt-4 grid grid-cols-3 gap-2">
                {breakdown.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-[var(--eco-border)]/80 bg-[var(--eco-surface-subtle)] px-3 py-2"
                  >
                    <dt className="text-[11px] font-medium text-[var(--eco-text-muted)]">
                      {item.label}
                    </dt>
                    <dd className="mt-0.5 text-[13px] font-semibold text-[var(--eco-text)] tabular-nums">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </div>

      {!loading && (
        <div className="mt-5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${badgeStyles}`}
          >
            <TrendIcon className="h-3.5 w-3.5" />
            <span className="sr-only">{srTrendContext}</span>
            <span>
              {metric ? formatTrendPercent(metric.trend.deltaPercent) : 'No prior baseline'}
            </span>
          </span>
        </div>
      )}
    </article>
  );
}

export function EnergyKpiGrid({ mode, kpis, loading }: EnergyKpiGridProps) {
  const isCo2 = mode === 'co2';
  const primaryMetric = isCo2 ? (kpis?.kgCo2e ?? null) : (kpis?.mgRadioactive ?? null);
  const avgMetric = isCo2
    ? (kpis?.avgKgCo2ePerDevice ?? null)
    : (kpis?.avgMgRadioactivePerDevice ?? null);
  const primaryScaled = primaryMetric
    ? isCo2
      ? formatCarbon(primaryMetric.value)
      : formatWaste(primaryMetric.value)
    : null;
  const avgScaled = avgMetric
    ? isCo2
      ? formatCarbon(avgMetric.value)
      : formatWaste(avgMetric.value)
    : null;
  const totalEnergyScaled = kpis ? formatEnergy(kpis.totalKwh.value) : null;
  const unitLabel = primaryScaled?.unit ?? (isCo2 ? 'kgCO₂e' : 'mg');
  const avgUnitLabel = avgScaled?.unit ?? (isCo2 ? 'kgCO₂e' : 'mg');
  const breakdownItems = kpis
    ? [
        { label: 'CPU', value: formatEnergy(kpis.cpuKwh).text },
        { label: 'Displays', value: formatEnergy(kpis.displayKwh).text },
        { label: 'Idle (AFK)', value: formatEnergy(kpis.afkKwh).text },
      ]
    : undefined;
  const deviceSubtext = kpis
    ? `Across ${formatInteger(kpis.deviceCount)} active devices`
    : undefined;

  return (
    <section
      aria-label="Energy key performance indicators"
      className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
    >
      <EnergyKpiCard
        title={isCo2 ? 'Energy Carbon Footprint' : 'Radioactive Waste'}
        metric={primaryMetric}
        unitLabel={unitLabel}
        formatValue={(v) => (isCo2 ? formatCarbon(v).formatted : formatWaste(v).formatted)}
        breakdown={breakdownItems}
        loading={loading}
        icon={
          isCo2 ? (
            <GlobeIcon className="h-4.5 w-4.5" />
          ) : (
            <AlertTriangleIcon className="h-4.5 w-4.5" />
          )
        }
        accent={isCo2 ? 'primary' : 'amber'}
      />
      <EnergyKpiCard
        title={isCo2 ? 'Average CO₂ per Device' : 'Average Waste per Device'}
        metric={avgMetric}
        unitLabel={`${avgUnitLabel} / device`}
        formatValue={(v) => (isCo2 ? formatCarbon(v).formatted : formatWaste(v).formatted)}
        subtext={deviceSubtext}
        loading={loading}
        icon={<UsersIcon className="h-4.5 w-4.5" />}
        accent={isCo2 ? 'secondary' : 'amber'}
      />
      <EnergyKpiCard
        title="Total Electricity Used"
        metric={kpis?.totalKwh ?? null}
        unitLabel={totalEnergyScaled?.unit ?? 'kWh'}
        formatValue={(v) => formatEnergy(v).formatted}
        subtext={
          kpis
            ? `Average ${formatEnergy(kpis.avgKwhPerDevice.value).text} per device`
            : undefined
        }
        loading={loading}
        icon={<ZapIcon className="h-4.5 w-4.5" />}
        accent="primary"
      />
    </section>
  );
}
