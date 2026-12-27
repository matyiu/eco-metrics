'use client';

import { useEffect, useRef, useState } from 'react';
import { XIcon } from '@/components/shared/Icons';
import {
  formatCarbon,
  formatEnergy,
  formatHours,
  formatInteger,
  formatMetricValue,
  formatWaste,
  resolveCarbonUnit,
  resolveEnergyUnit,
  resolveWasteUnit,
} from '@/components/shared/formatters';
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
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [data, setData] = useState<DeviceDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (deviceId) {
      if (!dialog.open) {
        previousFocusRef.current = document.activeElement as HTMLElement | null;
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
  }, [deviceId]);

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

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    previousFocusRef.current?.focus();
    previousFocusRef.current = null;
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="device-detail-title"
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          handleClose();
        }
      }}
      className="eco-drawer fixed inset-y-0 left-auto right-0 m-0 hidden h-dvh max-h-dvh w-full max-w-xl flex-col overflow-hidden border-l border-[var(--eco-border)] bg-[var(--eco-surface)] p-0 text-[var(--eco-text)] shadow-2xl"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--eco-border)] bg-[var(--eco-surface)] px-6 py-4">
        <div className="min-w-0">
          <h2
            id="device-detail-title"
            className="truncate text-lg font-bold tracking-tight text-[var(--eco-text)]"
          >
            {data?.deviceName ?? deviceId ?? 'Device Details'}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--eco-text-muted)]">
            ID: <span className="font-medium text-[var(--eco-text-secondary)]">{deviceId}</span> ·
            Period: {month}
            {data ? ` · Last user: ${data.lastUser}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close device details"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--eco-border)] text-[var(--eco-text-secondary)] transition-colors hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)]"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] px-4 py-3 text-sm font-medium text-[var(--eco-amber)]"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-4 animate-pulse" aria-busy="true">
            <div className="h-20 rounded-xl bg-[var(--eco-surface-muted)]" />
            <div className="h-32 rounded-xl bg-[var(--eco-surface-muted)]" />
            <div className="h-32 rounded-xl bg-[var(--eco-surface-muted)]" />
          </div>
        ) : data ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(() => {
                const carbon = formatCarbon(data.totals.kgCo2e);
                const waste = formatWaste(data.totals.mgRadioactive);
                return (
                  <>
                    <div className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                        Carbon
                      </p>
                      <p className="mt-1 text-base font-bold tabular-nums">
                        {carbon.formatted}{' '}
                        <span className="text-[11px] font-medium text-[var(--eco-text-muted)]">
                          {carbon.unit}
                        </span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                        Waste
                      </p>
                      <p className="mt-1 text-base font-bold tabular-nums">
                        {waste.formatted}{' '}
                        <span className="text-[11px] font-medium text-[var(--eco-text-muted)]">
                          {waste.unit}
                        </span>
                      </p>
                    </div>
                  </>
                );
              })()}
              <div className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                  Active
                </p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {formatHours(data.activeHours)}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                  AFK
                </p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {formatHours(data.afkHours)}
                </p>
              </div>
            </div>

            <section aria-label="Component breakdown">
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                Breakdown by Component
              </h3>
              {(() => {
                const componentRows = [
                  { label: 'CPU (Active)', data: data.byComponent.cpu },
                  { label: 'Displays', data: data.byComponent.displays },
                  { label: 'Idle (AFK)', data: data.byComponent.afk },
                ];
                const energyUnit = resolveEnergyUnit(
                  Math.max(0, ...componentRows.map((r) => Math.abs(r.data.kwh))),
                );
                const carbonUnit = resolveCarbonUnit(
                  Math.max(0, ...componentRows.map((r) => Math.abs(r.data.kgCo2e))),
                );
                const wasteUnit = resolveWasteUnit(
                  Math.max(0, ...componentRows.map((r) => Math.abs(r.data.mgRadioactive))),
                );
                return (
                  <div className="overflow-hidden rounded-xl border border-[var(--eco-border)]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--eco-surface-muted)] text-[var(--eco-text-secondary)]">
                        <tr>
                          <th scope="col" className="px-3.5 py-2.5 font-semibold">
                            Component
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">
                            {energyUnit}
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">
                            {carbonUnit}
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">
                            {wasteUnit} Waste
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--eco-border)]">
                        {componentRows.map((row) => (
                          <tr key={row.label} className="hover:bg-[var(--eco-surface-subtle)]">
                            <th scope="row" className="px-3.5 py-2.5 font-medium">
                              {row.label}
                            </th>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              {formatEnergy(row.data.kwh, { unit: energyUnit }).formatted}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              {formatCarbon(row.data.kgCo2e, { unit: carbonUnit }).formatted}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              {formatWaste(row.data.mgRadioactive, { unit: wasteUnit }).formatted}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </section>

            <section aria-label="Displays">
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                Connected Displays ({data.displays.length})
              </h3>
              {data.displays.length === 0 ? (
                <p className="text-xs text-[var(--eco-text-muted)]">
                  No external display metadata reported for this device.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.displays.map((display, idx) => (
                    <li
                      key={`${display.model ?? 'display'}-${idx}`}
                      className="flex items-center justify-between rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[var(--eco-text)]">
                          {display.model ?? 'Estimated display'}
                        </span>
                        <span className="ml-2 text-[var(--eco-text-muted)]">
                          {display.inches}&quot;
                        </span>
                      </div>
                      <span className="font-medium tabular-nums text-[var(--eco-text-secondary)]">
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
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                Breakdown by Country &amp; Emission Factors
              </h3>
              {data.byCountry.length === 0 ? (
                <p className="text-xs text-[var(--eco-text-muted)]">
                  No country-level energy recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.byCountry.map((entry) => (
                    <div
                      key={entry.countryCode}
                      className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[var(--eco-text)]">
                            {entry.countryCode}
                          </span>
                          <span
                            className={
                              entry.factor.status === 'final'
                                ? 'rounded-full border border-[var(--eco-primary-border)] bg-[var(--eco-primary-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--eco-primary)]'
                                : 'rounded-full border border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--eco-amber)]'
                            }
                          >
                            {entry.factor.status}
                          </span>
                        </div>
                        <span className="font-semibold tabular-nums text-[var(--eco-text)]">
                          {formatEnergy(entry.totalKwh).text} ·{' '}
                          {formatCarbon(entry.kgCo2e).text} ·{' '}
                          {formatWaste(entry.mgRadioactive).text}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] text-[var(--eco-text-muted)]">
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
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
                Recent Printers by Last User ({data.lastUser})
              </h3>
              {data.associatedPrinters.length === 0 ? (
                <p className="text-xs text-[var(--eco-text-muted)]">
                  No printing activity matched to user {data.lastUser} this month.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.associatedPrinters.map((printer) => (
                    <li
                      key={printer.printerName}
                      className="flex items-center justify-between rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] px-3.5 py-2.5 text-xs"
                    >
                      <span className="font-semibold text-[var(--eco-text)]">
                        {printer.printerName}
                      </span>
                      <span className="tabular-nums text-[var(--eco-text-secondary)]">
                        {formatInteger(printer.totalPages)} pages ·{' '}
                        {formatCarbon(printer.kgCo2e).text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </div>
    </dialog>
  );
}
