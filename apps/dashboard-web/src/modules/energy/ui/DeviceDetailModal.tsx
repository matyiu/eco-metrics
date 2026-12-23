'use client';

import { useEffect, useState } from 'react';
import { formatHours, formatInteger, formatMetricValue } from '@/components/shared/formatters';
import type { DeviceDetailResponse } from '../domain/types';
import { fetchDeviceDetail } from '../infrastructure/energy-api';

export interface DeviceDetailModalProps {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly deviceId: string | null;
  readonly onClose: () => void;
}

export function DeviceDetailModal({
  baseUrl,
  clientId,
  month,
  deviceId,
  onClose,
}: DeviceDetailModalProps) {
  const [data, setData] = useState<DeviceDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!deviceId) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deviceId, onClose]);

  useEffect(() => {
    if (!deviceId) {
      setData(null);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchDeviceDetail({
      baseUrl,
      clientId,
      deviceId,
      month,
      signal: controller.signal,
    })
      .then((response) => {
        setData(response);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load device details.');
        setData(null);
        setLoading(false);
      });

    return () => controller.abort();
  }, [baseUrl, clientId, deviceId, month]);

  if (!deviceId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-detail-title"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-[var(--eco-border)] bg-[var(--eco-surface)] shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--eco-border)] bg-[var(--eco-surface)] px-6 py-4">
          <div>
            <h3
              id="device-detail-title"
              className="text-lg font-semibold text-[var(--eco-text)]"
            >
              {data?.deviceName ?? deviceId}
            </h3>
            <p className="text-xs text-[var(--eco-text-muted)]">
              ID: {deviceId} · Period: {month}
              {data ? ` · Last user: ${data.lastUser}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close device details"
            className="rounded-lg border border-[var(--eco-border)] px-2.5 py-1 text-xs font-medium text-[var(--eco-text-muted)] hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)]"
          >
            Close
          </button>
        </div>

        <div className="space-y-6 p-6">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--eco-amber)]/40 bg-[var(--eco-amber-soft)] px-4 py-3 text-sm text-[var(--eco-amber)]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-4 animate-pulse" aria-busy="true">
              <div className="h-20 rounded-lg bg-[var(--eco-surface-muted)]" />
              <div className="h-32 rounded-lg bg-[var(--eco-surface-muted)]" />
              <div className="h-32 rounded-lg bg-[var(--eco-surface-muted)]" />
            </div>
          ) : data ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface-muted)]/50 p-3">
                  <p className="text-[11px] uppercase tracking-wide text-[var(--eco-text-muted)]">
                    Carbon
                  </p>
                  <p className="mt-1 text-base font-semibold tabular-nums">
                    {formatMetricValue(data.totals.kgCo2e)}{' '}
                    <span className="text-[11px] font-normal text-[var(--eco-text-muted)]">
                      kgCO₂e
                    </span>
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface-muted)]/50 p-3">
                  <p className="text-[11px] uppercase tracking-wide text-[var(--eco-text-muted)]">
                    Waste
                  </p>
                  <p className="mt-1 text-base font-semibold tabular-nums">
                    {formatMetricValue(data.totals.mgRadioactive)}{' '}
                    <span className="text-[11px] font-normal text-[var(--eco-text-muted)]">mg</span>
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface-muted)]/50 p-3">
                  <p className="text-[11px] uppercase tracking-wide text-[var(--eco-text-muted)]">
                    Active
                  </p>
                  <p className="mt-1 text-base font-semibold tabular-nums">
                    {formatHours(data.activeHours)}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface-muted)]/50 p-3">
                  <p className="text-[11px] uppercase tracking-wide text-[var(--eco-text-muted)]">
                    AFK
                  </p>
                  <p className="mt-1 text-base font-semibold tabular-nums">
                    {formatHours(data.afkHours)}
                  </p>
                </div>
              </div>

              <section aria-label="Component breakdown">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                  Breakdown by Component
                </h4>
                <div className="overflow-hidden rounded-lg border border-[var(--eco-border)]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--eco-surface-muted)]/60 text-[var(--eco-text-muted)]">
                      <tr>
                        <th className="px-3 py-2">Component</th>
                        <th className="px-3 py-2 text-right">kWh</th>
                        <th className="px-3 py-2 text-right">kgCO₂e</th>
                        <th className="px-3 py-2 text-right">mg Waste</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--eco-border)]">
                      {[
                        { label: 'CPU (Active)', data: data.byComponent.cpu },
                        { label: 'Displays', data: data.byComponent.displays },
                        { label: 'Idle (AFK)', data: data.byComponent.afk },
                      ].map((row) => (
                        <tr key={row.label}>
                          <td className="px-3 py-2 font-medium">{row.label}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatMetricValue(row.data.kwh)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatMetricValue(row.data.kgCo2e)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatMetricValue(row.data.mgRadioactive)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section aria-label="Displays">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                  Connected Displays ({data.displays.length})
                </h4>
                {data.displays.length === 0 ? (
                  <p className="text-xs text-[var(--eco-text-muted)]">
                    No external display metadata reported for this device.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {data.displays.map((display, idx) => (
                      <li
                        key={`${display.model ?? 'display'}-${idx}`}
                        className="flex items-center justify-between rounded-lg border border-[var(--eco-border)] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-[var(--eco-text)]">
                            {display.model ?? 'Estimated display'}
                          </span>
                          <span className="ml-2 text-[var(--eco-text-muted)]">
                            {display.inches}&quot;
                          </span>
                        </div>
                        <span className="tabular-nums text-[var(--eco-text-muted)]">
                          {display.powerWatts != null
                            ? `${formatMetricValue(display.powerWatts)} W`
                            : 'Estimated'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-label="Country emission breakdown">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                  Breakdown by Country &amp; Emission Factors
                </h4>
                {data.byCountry.length === 0 ? (
                  <p className="text-xs text-[var(--eco-text-muted)]">
                    No country-level energy recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.byCountry.map((entry) => (
                      <div
                        key={entry.countryCode}
                        className="rounded-lg border border-[var(--eco-border)] p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--eco-text)]">
                              {entry.countryCode}
                            </span>
                            <span
                              className={
                                entry.factor.status === 'final'
                                  ? 'rounded-full bg-[var(--eco-primary-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--eco-primary)]'
                                  : 'rounded-full bg-[var(--eco-amber-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--eco-amber)]'
                              }
                            >
                              {entry.factor.status}
                            </span>
                          </div>
                          <span className="tabular-nums font-medium">
                            {formatMetricValue(entry.totalKwh)} kWh ·{' '}
                            {formatMetricValue(entry.kgCo2e)} kgCO₂e ·{' '}
                            {formatMetricValue(entry.mgRadioactive)} mg
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--eco-text-muted)]">
                          Factor: {formatMetricValue(entry.factor.gCo2ePerKwh)} gCO₂e/kWh ·{' '}
                          {formatMetricValue(entry.factor.mgRadioactivePerKwh)} mg/kWh (
                          {entry.factor.source})
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section aria-label="Recent printers by last user">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                  Recent Printers by Last User ({data.lastUser})
                </h4>
                {data.associatedPrinters.length === 0 ? (
                  <p className="text-xs text-[var(--eco-text-muted)]">
                    No printing activity matched to user {data.lastUser} this month.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {data.associatedPrinters.map((printer) => (
                      <li
                        key={printer.printerName}
                        className="flex items-center justify-between rounded-lg border border-[var(--eco-border)] px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[var(--eco-text)]">
                          {printer.printerName}
                        </span>
                        <span className="tabular-nums text-[var(--eco-text-muted)]">
                          {formatInteger(printer.totalPages)} pages ·{' '}
                          {formatMetricValue(printer.kgCo2e)} kgCO₂e
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
