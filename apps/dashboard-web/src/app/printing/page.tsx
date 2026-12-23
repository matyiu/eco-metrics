'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { getCurrentUtcMonthAndYear } from '@/components/shared/formatters';
import { ContextualBanner } from '@/modules/overview/ui/ContextualBanner';
import type { PrintingSummaryResponse } from '@/modules/printing/domain/types';
import { fetchPrintingSummary } from '@/modules/printing/infrastructure/printing-api';
import { MonthlyPrintingChart } from '@/modules/printing/ui/MonthlyPrintingChart';
import { PrintingKpiGrid } from '@/modules/printing/ui/PrintingKpiGrid';

const DEFAULT_TENANT_ID = process.env['NEXT_PUBLIC_DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';
const ECO_API_URL = process.env['NEXT_PUBLIC_ECO_API_URL'] ?? 'http://localhost:3002';

export default function PrintingPage() {
  const initial = getCurrentUtcMonthAndYear();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [data, setData] = useState<PrintingSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchPrintingSummary({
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
        setError(err instanceof Error ? err.message : 'Unable to load printing data.');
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
      title="Printed Copies"
      description="Monthly printing volume, carbon footprint, annual history, and Top 100 printers and users."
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

      <PrintingKpiGrid kpis={data?.kpis ?? null} loading={loading} />

      <MonthlyPrintingChart
        year={year}
        series={data?.monthlySeries ?? []}
        loading={loading}
      />
    </AppShell>
  );
}
