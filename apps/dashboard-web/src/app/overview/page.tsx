'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import type { OverviewResponse } from '@/modules/overview/domain/types';
import { fetchOverview } from '@/modules/overview/infrastructure/overview-api';
import { ContextualBanner } from '@/modules/overview/ui/ContextualBanner';
import { EmissionsBreakdownCard } from '@/modules/overview/ui/EmissionsBreakdownCard';
import { KpiGrid } from '@/modules/overview/ui/KpiGrid';
import { MonthlyEmissionsChart } from '@/modules/overview/ui/MonthlyEmissionsChart';

const DEFAULT_TENANT_ID = process.env['NEXT_PUBLIC_DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';
const ECO_API_URL = process.env['NEXT_PUBLIC_ECO_API_URL'] ?? 'http://localhost:3002';

function getCurrentUtcMonthAndYear(): { month: string; year: string } {
  const now = new Date();
  const year = String(now.getUTCFullYear());
  const monthNumber = String(now.getUTCMonth() + 1).padStart(2, '0');
  return { month: `${year}-${monthNumber}`, year };
}

export default function OverviewPage() {
  const initial = getCurrentUtcMonthAndYear();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchOverview({
      baseUrl: ECO_API_URL,
      clientId: DEFAULT_TENANT_ID,
      month,
      year,
      signal: controller.signal,
    })
      .then((response) => {
        setData(response);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load overview data.');
        setData(null);
        setLoading(false);
      });

    return () => controller.abort();
  }, [month, year]);

  const energyValue = data?.kpis.energyKgCo2e.value ?? 0;
  const printingValue = data?.kpis.printingKgCo2e.value ?? 0;
  const primaryAction =
    energyValue >= printingValue
      ? { href: '/energy', label: 'Inspect energy devices' }
      : { href: '/printing', label: 'Review printed copies' };

  const statusBadge =
    data && !loading ? (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
          !data.dataFreshness.hasData
            ? 'border-[var(--eco-border)] bg-[var(--eco-surface-muted)] text-[var(--eco-text-muted)]'
            : data.dataFreshness.usesProvisionalFactors
              ? 'border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] text-[var(--eco-amber)]'
              : 'border-[var(--eco-primary-border)] bg-[var(--eco-primary-soft)] text-[var(--eco-primary)]'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            !data.dataFreshness.hasData
              ? 'bg-[var(--eco-text-muted)]'
              : data.dataFreshness.usesProvisionalFactors
                ? 'bg-[var(--eco-amber)]'
                : 'bg-[var(--eco-primary)]'
          }`}
          aria-hidden="true"
        />
        {data.dataFreshness.hasData
          ? `${data.dataFreshness.countries.join(', ') || 'Active'} · ${
              data.dataFreshness.usesProvisionalFactors ? 'Provisional factors' : 'Final factors'
            }`
          : 'No telemetry yet'}
      </span>
    ) : null;

  return (
    <AppShell
      tenantId={DEFAULT_TENANT_ID}
      month={month}
      year={year}
      onMonthChange={setMonth}
      onYearChange={setYear}
      statusBadge={statusBadge}
    >
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] px-4 py-3 text-sm font-medium text-[var(--eco-amber)]"
        >
          {error}
        </div>
      )}

      <ContextualBanner
        message={data?.contextualMessage ?? null}
        loading={loading}
        actionHref={data?.dataFreshness.hasData ? primaryAction.href : undefined}
        actionLabel={data?.dataFreshness.hasData ? primaryAction.label : undefined}
      />

      <KpiGrid kpis={data?.kpis ?? null} loading={loading} />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <MonthlyEmissionsChart
            year={year}
            series={data?.monthlySeries ?? []}
            loading={loading}
          />
        </div>
        <EmissionsBreakdownCard kpis={data?.kpis ?? null} loading={loading} />
      </div>
    </AppShell>
  );
}
