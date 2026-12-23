'use client';

import Link from 'next/link';
import { ArrowRightIcon, PrinterIcon, ZapIcon } from '@/components/shared/Icons';
import { formatMetricValue } from '../domain/formatters';
import type { OverviewResponse } from '../domain/types';

export interface EmissionsBreakdownCardProps {
  readonly kpis: OverviewResponse['kpis'] | null;
  readonly loading: boolean;
}

export function EmissionsBreakdownCard({ kpis, loading }: EmissionsBreakdownCardProps) {
  const energyValue = kpis?.energyKgCo2e.value ?? 0;
  const printingValue = kpis?.printingKgCo2e.value ?? 0;
  const total = energyValue + printingValue;

  const energyPct = total > 0 ? (energyValue / total) * 100 : 0;
  const printingPct = total > 0 ? (printingValue / total) * 100 : 0;

  return (
    <section
      aria-label="Emissions breakdown by source"
      className="flex flex-col justify-between rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-6 shadow-2xs"
    >
      <div>
        <h2 className="text-base font-semibold text-[var(--eco-text)]">Source Split</h2>
        <p className="mt-0.5 text-xs text-[var(--eco-text-muted)]">
          Where to focus reduction efforts first
        </p>

        {loading ? (
          <div className="mt-6 space-y-4 animate-pulse" aria-busy="true">
            <div className="h-4 w-full rounded-full bg-[var(--eco-surface-muted)]" />
            <div className="h-16 rounded-xl bg-[var(--eco-surface-muted)]" />
            <div className="h-16 rounded-xl bg-[var(--eco-surface-muted)]" />
          </div>
        ) : total <= 0 ? (
          <div className="mt-6 flex h-44 items-center justify-center rounded-xl border border-dashed border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-4 text-center">
            <p className="text-sm text-[var(--eco-text-muted)]">
              Source breakdown will appear once telemetry is recorded for this month.
            </p>
          </div>
        ) : (
          <>
            {/* Accessible stacked horizontal proportion bar */}
            <div
              className="mt-6 flex h-3.5 w-full overflow-hidden rounded-full bg-[var(--eco-surface-muted)]"
              role="img"
              aria-label={`Energy accounts for ${energyPct.toFixed(0)} percent and printing accounts for ${printingPct.toFixed(0)} percent of total emissions.`}
            >
              <div
                className="h-full bg-[var(--eco-chart-energy)] transition-all duration-300"
                style={{ width: `${energyPct}%` }}
              />
              <div
                className="h-full border-l-2 border-white bg-[var(--eco-chart-printing)] transition-all duration-300"
                style={{ width: `${printingPct}%` }}
              />
            </div>

            <ul className="mt-5 space-y-3">
              <li>
                <Link
                  href="/energy"
                  className="group flex items-center justify-between gap-3 rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5 transition-all hover:border-[var(--eco-primary-border)] hover:bg-[var(--eco-primary-soft)]/60"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--eco-primary-soft)] text-[var(--eco-primary)]"
                      aria-hidden="true"
                    >
                      <ZapIcon className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[var(--eco-text)]">Energy Use</p>
                      <p className="text-xs text-[var(--eco-text-muted)] tabular-nums">
                        {formatMetricValue(energyValue)} kgCO₂e
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--eco-primary)] tabular-nums">
                      {energyPct.toFixed(0)}%
                    </span>
                    <ArrowRightIcon className="h-4 w-4 text-[var(--eco-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--eco-primary)]" />
                  </div>
                </Link>
              </li>

              <li>
                <Link
                  href="/printing"
                  className="group flex items-center justify-between gap-3 rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5 transition-all hover:border-[var(--eco-secondary)]/40 hover:bg-[var(--eco-secondary-soft)]/60"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--eco-secondary-soft)] text-[var(--eco-secondary)]"
                      aria-hidden="true"
                    >
                      <PrinterIcon className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[var(--eco-text)]">Printing</p>
                      <p className="text-xs text-[var(--eco-text-muted)] tabular-nums">
                        {formatMetricValue(printingValue)} kgCO₂e
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--eco-secondary)] tabular-nums">
                      {printingPct.toFixed(0)}%
                    </span>
                    <ArrowRightIcon className="h-4 w-4 text-[var(--eco-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--eco-secondary)]" />
                  </div>
                </Link>
              </li>
            </ul>
          </>
        )}
      </div>

      {!loading && total > 0 && (
        <p className="mt-4 border-t border-[var(--eco-border)]/70 pt-3 text-xs text-[var(--eco-text-muted)]">
          Primary lever:{' '}
          <strong className="font-semibold text-[var(--eco-text)]">
            {energyValue >= printingValue ? 'Reduce idle (AFK) device power' : 'Lower color print volume'}
          </strong>
        </p>
      )}
    </section>
  );
}
