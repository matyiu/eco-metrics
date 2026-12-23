'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { getCurrentUtcMonthAndYear } from '@/components/shared/formatters';
import { ContextualBanner } from '@/modules/overview/ui/ContextualBanner';
import type {
  PrintingRankingsResponse,
  PrintingSummaryResponse,
} from '@/modules/printing/domain/types';
import {
  fetchPrintingRankings,
  fetchPrintingSummary,
} from '@/modules/printing/infrastructure/printing-api';
import { MonthlyPrintingChart } from '@/modules/printing/ui/MonthlyPrintingChart';
import { PrintingKpiGrid } from '@/modules/printing/ui/PrintingKpiGrid';
import { PrintingRankingsTable } from '@/modules/printing/ui/PrintingRankingsTable';

const DEFAULT_TENANT_ID = process.env['NEXT_PUBLIC_DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';
const ECO_API_URL = process.env['NEXT_PUBLIC_ECO_API_URL'] ?? 'http://localhost:3002';
const PAGE_LIMIT = 20;

export default function PrintingPage() {
  const initial = getCurrentUtcMonthAndYear();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);

  const [summary, setSummary] = useState<PrintingSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [rankingBy, setRankingBy] = useState<'printers' | 'users'>('printers');
  const [page, setPage] = useState(1);
  const [rankings, setRankings] = useState<PrintingRankingsResponse | null>(null);
  const [rankingsLoading, setRankingsLoading] = useState(true);
  const [rankingsError, setRankingsError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [month, rankingBy]);

  useEffect(() => {
    const controller = new AbortController();
    setSummaryLoading(true);
    setSummaryError(null);

    fetchPrintingSummary({
      baseUrl: ECO_API_URL,
      clientId: DEFAULT_TENANT_ID,
      month,
      year,
      signal: controller.signal,
    })
      .then((response) => {
        setSummary(response);
        setSummaryLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setSummaryError(err instanceof Error ? err.message : 'Unable to load printing data.');
        setSummary(null);
        setSummaryLoading(false);
      });

    return () => controller.abort();
  }, [month, year]);

  useEffect(() => {
    const controller = new AbortController();
    setRankingsLoading(true);
    setRankingsError(null);

    fetchPrintingRankings({
      baseUrl: ECO_API_URL,
      clientId: DEFAULT_TENANT_ID,
      month,
      by: rankingBy,
      page,
      limit: PAGE_LIMIT,
      signal: controller.signal,
    })
      .then((response) => {
        setRankings(response);
        setRankingsLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setRankingsError(err instanceof Error ? err.message : 'Unable to load rankings.');
        setRankings(null);
        setRankingsLoading(false);
      });

    return () => controller.abort();
  }, [month, rankingBy, page]);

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
      {summaryError && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] px-4 py-3 text-sm font-medium text-[var(--eco-amber)]"
        >
          {summaryError}
        </div>
      )}

      <ContextualBanner message={summary?.contextualMessage ?? null} loading={summaryLoading} />

      <PrintingKpiGrid kpis={summary?.kpis ?? null} loading={summaryLoading} />

      <MonthlyPrintingChart
        year={year}
        series={summary?.monthlySeries ?? []}
        loading={summaryLoading}
      />

      <PrintingRankingsTable
        by={rankingBy}
        onByChange={setRankingBy}
        data={rankings}
        loading={rankingsLoading}
        error={rankingsError}
        page={page}
        limit={PAGE_LIMIT}
        onPageChange={setPage}
      />
    </AppShell>
  );
}
