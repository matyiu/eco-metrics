'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import type { OverviewResponse } from '@/modules/overview/domain/types';
import { fetchOverview } from '@/modules/overview/infrastructure/overview-api';
import { ContextualBanner } from '@/modules/overview/ui/ContextualBanner';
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

  return (
    <AppShell
      tenantId={DEFAULT_TENANT_ID}
      month={month}
      year={year}
      onMonthChange={setMonth}
      onYearChange={setYear}
    >
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--eco-amber)]/40 bg-[var(--eco-amber-soft)] px-4 py-3 text-sm text-[var(--eco-amber)]"
        >
          {error}
        </div>
      )}

      <ContextualBanner message={data?.contextualMessage ?? null} loading={loading} />

      <KpiGrid kpis={data?.kpis ?? null} loading={loading} />

      {data && !loading && (
        <p className="text-xs text-[var(--eco-text-muted)]">
          {data.dataFreshness.hasData
            ? `Active countries: ${data.dataFreshness.countries.join(', ') || 'None'}${
                data.dataFreshness.usesProvisionalFactors
                  ? ' · Includes provisional emission factors'
                  : ' · Final emission factors'
              }`
            : `No consolidated telemetry recorded yet for ${month}.`}
        </p>
      )}

      <MonthlyEmissionsChart
        year={year}
        series={data?.monthlySeries ?? []}
        loading={loading}
      />
    </AppShell>
  );
}
