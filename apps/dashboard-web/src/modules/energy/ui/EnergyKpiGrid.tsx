'use client';

import {
  formatInteger,
  formatMetricValue,
  formatTrendPercent,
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

interface EnergyCardProps {
  readonly title: string;
  readonly metric: EnergyKpiValue | null;
  readonly unitLabel: string;
  readonly subtext?: string;
  readonly loading: boolean;
}

function EnergyKpiCard({ title, metric, unitLabel, subtext, loading }: EnergyCardProps) {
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
          <div className="h-4 w-44 rounded bg-[var(--eco-surface-muted)]" />
          <div className="h-5 w-36 rounded-full bg-[var(--eco-surface-muted)]" />
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-[var(--eco-text)]">
              {metric ? formatMetricValue(metric.value) : '—'}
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

export function EnergyKpiGrid({ mode, kpis, loading }: EnergyKpiGridProps) {
  const isCo2 = mode === 'co2';
  const unitLabel = isCo2 ? 'kgCO₂e' : 'mg';
  const kwhSubtext = kpis
    ? `CPU ${formatMetricValue(kpis.cpuKwh)} · Display ${formatMetricValue(kpis.displayKwh)} · AFK ${formatMetricValue(kpis.afkKwh)} kWh`
    : undefined;
  const deviceSubtext = kpis
    ? `Across ${formatInteger(kpis.deviceCount)} active devices`
    : undefined;

  return (
    <section
      aria-label="Energy key performance indicators"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <EnergyKpiCard
        title={isCo2 ? 'Energy Carbon Footprint' : 'Radioactive Waste'}
        metric={isCo2 ? (kpis?.kgCo2e ?? null) : (kpis?.mgRadioactive ?? null)}
        unitLabel={unitLabel}
        subtext={kwhSubtext}
        loading={loading}
      />
      <EnergyKpiCard
        title={isCo2 ? 'Average CO₂ per Device' : 'Average Waste per Device'}
        metric={
          isCo2
            ? (kpis?.avgKgCo2ePerDevice ?? null)
            : (kpis?.avgMgRadioactivePerDevice ?? null)
        }
        unitLabel={`${unitLabel} / device`}
        subtext={deviceSubtext}
        loading={loading}
      />
      <EnergyKpiCard
        title="Total Electricity Used"
        metric={kpis?.totalKwh ?? null}
        unitLabel="kWh"
        subtext={
          kpis
            ? `Avg ${formatMetricValue(kpis.avgKwhPerDevice.value)} kWh / device`
            : undefined
        }
        loading={loading}
      />
    </section>
  );
}
