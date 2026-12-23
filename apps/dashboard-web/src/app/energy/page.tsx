'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { getCurrentUtcMonthAndYear } from '@/components/shared/formatters';
import type {
  EnergyMetricMode,
  EnergySummaryResponse,
} from '@/modules/energy/domain/types';
import { fetchEnergySummary } from '@/modules/energy/infrastructure/energy-api';
import {
  readMetricPreference,
  writeMetricPreference,
} from '@/modules/energy/infrastructure/metric-preference';
import { DailyEnergyChart } from '@/modules/energy/ui/DailyEnergyChart';
import { DeviceDetailModal } from '@/modules/energy/ui/DeviceDetailModal';
import { EnergyKpiGrid } from '@/modules/energy/ui/EnergyKpiGrid';
import { EnergyRankingsSection } from '@/modules/energy/ui/EnergyRankingsSection';
import { MetricModeSwitch } from '@/modules/energy/ui/MetricModeSwitch';
import { ContextualBanner } from '@/modules/overview/ui/ContextualBanner';

const DEFAULT_TENANT_ID = process.env['NEXT_PUBLIC_DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';
const ECO_API_URL = process.env['NEXT_PUBLIC_ECO_API_URL'] ?? 'http://localhost:3002';

export default function EnergyPage() {
  const initial = getCurrentUtcMonthAndYear();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [metricMode, setMetricMode] = useState<EnergyMetricMode>('co2');

  const [summary, setSummary] = useState<EnergySummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  useEffect(() => {
    setMetricMode(readMetricPreference());
  }, []);

  const handleMetricChange = (next: EnergyMetricMode) => {
    setMetricMode(next);
    writeMetricPreference(next);
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchEnergySummary({
      baseUrl: ECO_API_URL,
      clientId: DEFAULT_TENANT_ID,
      month,
      signal: controller.signal,
    })
      .then((response) => {
        setSummary(response);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load energy data.');
        setSummary(null);
        setLoading(false);
      });

    return () => controller.abort();
  }, [month]);

  const activeMessage = summary
    ? metricMode === 'co2'
      ? summary.contextualMessage.co2
      : summary.contextualMessage.radioactive
    : null;

  const statusBadge =
    summary && !loading ? (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
          !summary.dataFreshness.hasData
            ? 'border-[var(--eco-border)] bg-[var(--eco-surface-muted)] text-[var(--eco-text-muted)]'
            : summary.dataFreshness.usesProvisionalFactors
              ? 'border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] text-[var(--eco-amber)]'
              : 'border-[var(--eco-primary-border)] bg-[var(--eco-primary-soft)] text-[var(--eco-primary)]'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            !summary.dataFreshness.hasData
              ? 'bg-[var(--eco-text-muted)]'
              : summary.dataFreshness.usesProvisionalFactors
                ? 'bg-[var(--eco-amber)]'
                : 'bg-[var(--eco-primary)]'
          }`}
          aria-hidden="true"
        />
        {summary.dataFreshness.hasData
          ? `${summary.dataFreshness.countries.join(', ') || 'Active'} · ${
              summary.dataFreshness.usesProvisionalFactors ? 'Provisional factors' : 'Final factors'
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
      title="Energy"
      description="Electricity consumption, multi-country carbon and radioactive waste impact, and Top 100 devices."
      showYearSelector={false}
      headerActions={<MetricModeSwitch value={metricMode} onChange={handleMetricChange} />}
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

      <ContextualBanner message={activeMessage} loading={loading} />

      <EnergyKpiGrid mode={metricMode} kpis={summary?.kpis ?? null} loading={loading} />

      <DailyEnergyChart
        month={month}
        mode={metricMode}
        series={summary?.dailySeries ?? []}
        loading={loading}
      />

      <EnergyRankingsSection
        baseUrl={ECO_API_URL}
        clientId={DEFAULT_TENANT_ID}
        month={month}
        mode={metricMode}
        onSelectDevice={setSelectedDeviceId}
      />

      <DeviceDetailModal
        baseUrl={ECO_API_URL}
        clientId={DEFAULT_TENANT_ID}
        month={month}
        deviceId={selectedDeviceId}
        onClose={() => setSelectedDeviceId(null)}
      />
    </AppShell>
  );
}
