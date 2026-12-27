'use client';

import { useEffect, useState } from 'react';
import { PaginationControls } from '@/components/shared/PaginationControls';
import {
  formatCarbon,
  formatEnergy,
  formatHours,
  formatWaste,
  resolveCarbonUnit,
  resolveEnergyUnit,
  resolveWasteUnit,
} from '@/components/shared/formatters';
import type {
  EnergyMetricMode,
  EnergyRankingSortBy,
  EnergyRankingsResponse,
} from '../domain/types';
import { fetchEnergyRankings } from '../infrastructure/energy-api';

export type RankingTabId = 'active-impact' | 'afk-impact' | 'active-hours' | 'afk-hours';

export interface EnergyRankingsSectionProps {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly month: string;
  readonly mode: EnergyMetricMode;
  readonly onSelectDevice?: (deviceId: string) => void;
}

const PAGE_LIMIT = 20;

const TABS: readonly { readonly id: RankingTabId; readonly label: string }[] = [
  { id: 'active-impact', label: 'Active Impact' },
  { id: 'afk-impact', label: 'Idle (AFK) Impact' },
  { id: 'active-hours', label: 'Active Hours' },
  { id: 'afk-hours', label: 'Idle (AFK) Hours' },
];

function resolveSortBy(tab: RankingTabId, mode: EnergyMetricMode): EnergyRankingSortBy {
  switch (tab) {
    case 'active-impact':
      return mode === 'co2' ? 'activeCo2' : 'activeRadioactive';
    case 'afk-impact':
      return mode === 'co2' ? 'afkCo2' : 'afkRadioactive';
    case 'active-hours':
      return 'activeHours';
    case 'afk-hours':
      return 'afkHours';
  }
}

export function EnergyRankingsSection({
  baseUrl,
  clientId,
  month,
  mode,
  onSelectDevice,
}: EnergyRankingsSectionProps) {
  const [activeTab, setActiveTab] = useState<RankingTabId>('active-impact');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<EnergyRankingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sortBy = resolveSortBy(activeTab, mode);
  const isCo2 = mode === 'co2';
  const items = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const maxEnergyKwh = Math.max(0, ...items.map((item) => Math.abs(item.totalKwh)));
  const energyUnit = resolveEnergyUnit(maxEnergyKwh);
  const maxCarbonKg = Math.max(0, ...items.map((item) => Math.abs(item.kgCo2e)));
  const carbonUnit = resolveCarbonUnit(maxCarbonKg);
  const maxWasteMg = Math.max(0, ...items.map((item) => Math.abs(item.mgRadioactive)));
  const wasteUnit = resolveWasteUnit(maxWasteMg);
  const unitLabel = isCo2 ? carbonUnit : wasteUnit;

  useEffect(() => {
    setPage(1);
  }, [month, activeTab, mode]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchEnergyRankings({
      baseUrl,
      clientId,
      month,
      sortBy,
      page,
      limit: PAGE_LIMIT,
      signal: controller.signal,
    })
      .then((response) => {
        setData(response);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load device rankings.');
        setData(null);
        setLoading(false);
      });

    return () => controller.abort();
  }, [baseUrl, clientId, month, sortBy, page]);

  return (
    <section
      aria-label="Top 100 device energy rankings"
      className="rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--eco-border)] px-6 py-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--eco-text)]">Top 100 Devices</h2>
          <p className="mt-0.5 text-xs text-[var(--eco-text-muted)]">
            Multi-country impact calculated at read time ({isCo2 ? 'CO₂ Footprint' : 'Radioactive Waste'})
            {onSelectDevice ? ' — select any device for full breakdown' : ''}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Device ranking views"
          className="inline-flex flex-wrap rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-muted)] p-0.5"
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-[var(--eco-surface)] text-[var(--eco-primary)] shadow-2xs'
                  : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="m-4 rounded-xl border border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)] px-4 py-2.5 text-sm font-medium text-[var(--eco-amber)]"
        >
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--eco-border)] bg-[var(--eco-surface-muted)]/70 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
            <tr>
              <th scope="col" className="w-12 px-4 py-3 text-right">
                #
              </th>
              <th scope="col" className="px-4 py-3">
                Device
              </th>
              <th scope="col" className="px-4 py-3">
                Last User
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Active Time
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                AFK Time
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Energy ({energyUnit})
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Active ({unitLabel})
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                AFK ({unitLabel})
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Total ({unitLabel})
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--eco-border)]">
            {loading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  <td colSpan={9} className="px-4 py-3.5">
                    <div className="h-4 w-full rounded bg-[var(--eco-surface-muted)]" />
                  </td>
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={9}
                  className="px-4 py-10 text-center text-sm text-[var(--eco-text-muted)]"
                >
                  No device energy activity recorded for this month.
                </td>
              </tr>
            ) : (
              items.map((item, idx) => {
                const activeVal = isCo2 ? item.activeKgCo2e : item.activeMgRadioactive;
                const afkVal = isCo2 ? item.afkKgCo2e : item.afkMgRadioactive;
                const totalVal = isCo2 ? item.kgCo2e : item.mgRadioactive;
                return (
                  <tr
                    key={item.deviceId}
                    onClick={onSelectDevice ? () => onSelectDevice(item.deviceId) : undefined}
                    className={
                      onSelectDevice
                        ? 'cursor-pointer transition-colors hover:bg-[var(--eco-primary-soft)]/50'
                        : 'hover:bg-[var(--eco-surface-subtle)]'
                    }
                  >
                    <td className="px-4 py-3 text-right text-xs text-[var(--eco-text-muted)] tabular-nums">
                      {(page - 1) * PAGE_LIMIT + idx + 1}
                    </td>
                    <td className="px-4 py-3">
                      {onSelectDevice ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onSelectDevice(item.deviceId);
                          }}
                          className="rounded-sm text-left transition-colors hover:text-[var(--eco-primary)]"
                        >
                          <div className="font-semibold text-[var(--eco-text)] hover:text-[var(--eco-primary)]">
                            {item.deviceName}
                          </div>
                          <div className="text-xs text-[var(--eco-text-muted)]">{item.deviceId}</div>
                        </button>
                      ) : (
                        <>
                          <div className="font-semibold text-[var(--eco-text)]">
                            {item.deviceName}
                          </div>
                          <div className="text-xs text-[var(--eco-text-muted)]">{item.deviceId}</div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--eco-text-secondary)]">{item.lastUser}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatHours(item.activeHours)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatHours(item.afkHours)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatEnergy(item.totalKwh, { unit: energyUnit }).formatted}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {isCo2
                        ? formatCarbon(activeVal, { unit: carbonUnit }).formatted
                        : formatWaste(activeVal, { unit: wasteUnit }).formatted}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {isCo2
                        ? formatCarbon(afkVal, { unit: carbonUnit }).formatted
                        : formatWaste(afkVal, { unit: wasteUnit }).formatted}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {isCo2
                        ? formatCarbon(totalVal, { unit: carbonUnit }).formatted
                        : formatWaste(totalVal, { unit: wasteUnit }).formatted}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <PaginationControls
        page={page}
        limit={PAGE_LIMIT}
        total={total}
        onPageChange={setPage}
        loading={loading}
      />
    </section>
  );
}
