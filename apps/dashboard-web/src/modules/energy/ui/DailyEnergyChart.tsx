'use client';

import { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { BarChartIcon, TableIcon } from '@/components/shared/Icons';
import {
  convertCarbon,
  convertWaste,
  formatCarbon,
  formatEnergy,
  formatMetricValue,
  formatWaste,
  resolveCarbonUnit,
  resolveEnergyUnit,
  resolveWasteUnit,
} from '@/components/shared/formatters';
import type { DailyEnergyPoint, EnergyMetricMode } from '../domain/types';

export interface DailyEnergyChartProps {
  readonly month: string; // YYYY-MM
  readonly mode: EnergyMetricMode;
  readonly series: readonly DailyEnergyPoint[];
  readonly loading: boolean;
}

export function DailyEnergyChart({ month, mode, series, loading }: DailyEnergyChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  const isCo2 = mode === 'co2';
  const maxCarbonKg = Math.max(0, ...series.map((point) => Math.abs(point.kgCo2e)));
  const carbonUnit = resolveCarbonUnit(maxCarbonKg);
  const maxWasteMg = Math.max(0, ...series.map((point) => Math.abs(point.mgRadioactive)));
  const wasteUnit = resolveWasteUnit(maxWasteMg);
  const maxEnergyKwh = Math.max(0, ...series.map((point) => Math.abs(point.totalKwh)));
  const energyUnit = resolveEnergyUnit(maxEnergyKwh);
  const unitLabel = isCo2 ? carbonUnit : wasteUnit;
  const barColor = isCo2 ? '#0f6b47' : '#9c5607';
  const hasAnyValue = series.some((point) =>
    isCo2 ? point.kgCo2e > 0 : point.mgRadioactive > 0 || point.totalKwh > 0,
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || loading || !hasAnyValue || viewMode !== 'chart') {
      return;
    }

    const existing = echarts.getInstanceByDom(container);
    if (existing) {
      existing.dispose();
    }
    const chart = echarts.init(container);
    const labels = series.map((point) => point.date.slice(8, 10));
    const values = series.map((point) =>
      isCo2
        ? convertCarbon(point.kgCo2e, carbonUnit)
        : convertWaste(point.mgRadioactive, wasteUnit),
    );

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#102019',
        borderColor: '#102019',
        textStyle: { color: '#ffffff', fontSize: 12 },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const entry = items[0] as { dataIndex?: number; marker?: string };
          const point = series[entry.dataIndex ?? 0];
          if (!point) return '';
          const formattedImpact = isCo2
            ? formatCarbon(point.kgCo2e).text
            : formatWaste(point.mgRadioactive).text;
          return `<div style="font-size:12px;">
            <div style="font-weight:700;margin-bottom:4px;">${point.date}</div>
            ${entry.marker ?? ''} ${isCo2 ? 'Carbon Footprint' : 'Radioactive Waste'}: <strong>${formattedImpact}</strong><br/>
            Electricity: <strong>${formatEnergy(point.totalKwh).text}</strong>
          </div>`;
        },
      },
      grid: {
        left: 12,
        right: 12,
        top: 32,
        bottom: 28,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#c9d5ce' } },
        axisTick: { show: false },
        axisLabel: { color: '#4a6155', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: unitLabel,
        nameGap: 14,
        nameTextStyle: { color: '#4a6155', fontSize: 11, fontWeight: 600 },
        splitLine: { lineStyle: { color: '#e8efeb', type: 'dashed' } },
        axisLabel: {
          color: '#4a6155',
          fontSize: 12,
          formatter: (val: number) => formatMetricValue(val),
        },
      },
      series: [
        {
          name: isCo2 ? 'Carbon Footprint' : 'Radioactive Waste',
          type: 'bar',
          itemStyle: { color: barColor, borderRadius: [5, 5, 0, 0] },
          barMaxWidth: 22,
          data: values,
        },
      ],
    });

    const resizeObserver = new ResizeObserver(() => {
      chart.resize();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.dispose();
    };
  }, [series, isCo2, carbonUnit, wasteUnit, unitLabel, barColor, loading, hasAnyValue, viewMode]);

  return (
    <section
      aria-label="Daily energy impact chart"
      className="rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-6 shadow-2xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--eco-text)]">
            Daily {isCo2 ? 'Carbon Footprint' : 'Radioactive Waste'} ({month})
          </h2>
          <p className="mt-0.5 text-xs text-[var(--eco-text-muted)]">
            Day-by-day energy impact in {unitLabel} — switch metrics anytime with zero reload
          </p>
        </div>

        {hasAnyValue && !loading && (
          <div
            role="group"
            aria-label="Display mode"
            className="inline-flex rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-muted)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'chart'}
              onClick={() => setViewMode('chart')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'chart'
                  ? 'bg-[var(--eco-surface)] text-[var(--eco-text)] shadow-2xs'
                  : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
              }`}
            >
              <BarChartIcon className="h-3.5 w-3.5" />
              Chart
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'table'
                  ? 'bg-[var(--eco-surface)] text-[var(--eco-text)] shadow-2xs'
                  : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Table
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div
          aria-busy="true"
          className="mt-6 h-72 w-full animate-pulse rounded-xl bg-[var(--eco-surface-muted)]"
        />
      ) : !hasAnyValue ? (
        <div className="mt-6 flex h-72 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-6 text-center">
          <BarChartIcon className="h-7 w-7 text-[var(--eco-text-muted)]" />
          <p className="text-sm font-medium text-[var(--eco-text)]">
            No energy telemetry recorded yet for {month}.
          </p>
        </div>
      ) : viewMode === 'chart' ? (
        <div key="chart-view" className="mt-6">
          <div
            ref={containerRef}
            role="img"
            aria-label={`Bar chart showing daily energy ${isCo2 ? 'carbon footprint' : 'radioactive waste'} for ${month} in ${unitLabel}. Switch to Table view for exact daily values.`}
            className="h-72 w-full"
          />
        </div>
      ) : (
        <div
          key="table-view"
          className="mt-6 max-h-80 overflow-auto rounded-xl border border-[var(--eco-border)]"
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              Daily energy impact for {month} in {unitLabel}
            </caption>
            <thead className="sticky top-0 border-b border-[var(--eco-border)] bg-[var(--eco-surface-muted)] text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Date
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Electricity ({energyUnit})
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  {isCo2 ? `Carbon (${carbonUnit})` : `Waste (${wasteUnit})`}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--eco-border)]">
              {series.map((point) => (
                <tr key={point.date} className="hover:bg-[var(--eco-surface-subtle)]">
                  <th scope="row" className="px-4 py-2 font-medium text-[var(--eco-text)] tabular-nums">
                    {point.date}
                  </th>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatEnergy(point.totalKwh, { unit: energyUnit }).formatted}
                  </td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">
                    {isCo2
                      ? formatCarbon(point.kgCo2e, { unit: carbonUnit }).formatted
                      : formatWaste(point.mgRadioactive, { unit: wasteUnit }).formatted}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
