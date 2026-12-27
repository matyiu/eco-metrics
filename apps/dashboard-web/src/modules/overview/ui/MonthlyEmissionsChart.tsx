'use client';

import { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { BarChartIcon, TableIcon } from '@/components/shared/Icons';
import {
  convertCarbon,
  formatCarbon,
  formatMetricValue,
  resolveCarbonUnit,
} from '../domain/formatters';
import type { MonthlyOverviewPoint } from '../domain/types';

export interface MonthlyEmissionsChartProps {
  readonly year: string;
  readonly series: readonly MonthlyOverviewPoint[];
  readonly loading: boolean;
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function MonthlyEmissionsChart({ year, series, loading }: MonthlyEmissionsChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  const hasAnyValue = series.some((point) => point.totalKgCo2e > 0);
  const annualTotal = series.reduce((sum, point) => sum + point.totalKgCo2e, 0);
  const maxMonthlyKg = Math.max(0, ...series.map((point) => Math.abs(point.totalKgCo2e)));
  const carbonUnit = resolveCarbonUnit(maxMonthlyKg);
  const annualTotalFormatted = formatCarbon(annualTotal);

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
    chartRef.current = chart;

    const labels = series.map((point, index) => {
      const monthIndex = Number(point.month.slice(5, 7)) - 1;
      return MONTH_LABELS[monthIndex] ?? MONTH_LABELS[index] ?? point.month;
    });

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
          const first = items[0] as { axisValueLabel?: string };
          let total = 0;
          const lines = items.map((item) => {
            const entry = item as { seriesName: string; value: number; marker: string };
            total += Number(entry.value ?? 0);
            const kgVal = carbonUnit === 'gCO₂e' ? entry.value / 1000 : entry.value;
            return `${entry.marker} ${entry.seriesName}: <strong>${formatCarbon(kgVal).text}</strong>`;
          });
          const totalKg = carbonUnit === 'gCO₂e' ? total / 1000 : total;
          lines.push(
            `<div style="margin-top:6px;border-top:1px solid rgba(255,255,255,0.2);padding-top:6px;">Total: <strong>${formatCarbon(totalKg).text}</strong></div>`,
          );
          return `<div style="font-size:12px;"><div style="font-weight:700;margin-bottom:4px;">${first.axisValueLabel ?? ''} ${year}</div>${lines.join('<br/>')}</div>`;
        },
      },
      legend: {
        bottom: 0,
        itemWidth: 12,
        itemHeight: 12,
        icon: 'roundRect',
        textStyle: { color: '#4a6155', fontSize: 12, fontWeight: 500 },
      },
      grid: {
        left: 12,
        right: 12,
        top: 36,
        bottom: 44,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#c9d5ce' } },
        axisTick: { show: false },
        axisLabel: { color: '#4a6155', fontSize: 12 },
      },
      yAxis: {
        type: 'value',
        name: carbonUnit,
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
          name: 'Energy',
          type: 'bar',
          stack: 'emissions',
          itemStyle: { color: '#0f6b47', borderRadius: [0, 0, 2, 2] },
          barMaxWidth: 34,
          data: series.map((point) => convertCarbon(point.energyKgCo2e, carbonUnit)),
        },
        {
          name: 'Printing',
          type: 'bar',
          stack: 'emissions',
          itemStyle: {
            color: '#2c71a8',
            borderColor: '#ffffff',
            borderWidth: 1,
            borderRadius: [5, 5, 0, 0],
          },
          barMaxWidth: 34,
          data: series.map((point) => convertCarbon(point.printingKgCo2e, carbonUnit)),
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
      chartRef.current = null;
    };
  }, [series, year, carbonUnit, loading, hasAnyValue, viewMode]);

  return (
    <section
      aria-label="Annual monthly emissions chart"
      className="rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-6 shadow-2xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--eco-text)]">
            Monthly Carbon Footprint ({year})
          </h2>
          <p className="mt-0.5 text-xs text-[var(--eco-text-muted)]">
            Energy vs. Printing emissions stacked by month ({carbonUnit})
            {hasAnyValue && !loading && (
              <>
                {' '}
                · Annual total:{' '}
                <strong className="font-semibold text-[var(--eco-text)] tabular-nums">
                  {annualTotalFormatted.text}
                </strong>
              </>
            )}
          </p>
        </div>

        {/* Accessible Chart / Table switcher */}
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
            No emissions recorded yet for {year}.
          </p>
          <p className="text-xs text-[var(--eco-text-muted)]">
            Switch to another year or wait for consolidated device telemetry to arrive.
          </p>
        </div>
      ) : viewMode === 'chart' ? (
        <div key="chart-view" className="mt-6">
          <div
            ref={containerRef}
            role="img"
            aria-label={`Stacked bar chart showing monthly carbon footprint for ${year} split by energy and printing. Annual total is ${annualTotalFormatted.text}. Switch to Table view for exact monthly values.`}
            className="h-72 w-full"
          />
        </div>
      ) : (
        <div
          key="table-view"
          className="mt-6 overflow-x-auto rounded-xl border border-[var(--eco-border)]"
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              Monthly carbon footprint breakdown for {year} in {carbonUnit}
            </caption>
            <thead className="border-b border-[var(--eco-border)] bg-[var(--eco-surface-muted)] text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Month
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Energy ({carbonUnit})
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Printing ({carbonUnit})
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Total ({carbonUnit})
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--eco-border)]">
              {series.map((point, index) => {
                const monthIndex = Number(point.month.slice(5, 7)) - 1;
                const label = MONTH_LABELS[monthIndex] ?? MONTH_LABELS[index] ?? point.month;
                return (
                  <tr key={point.month} className="hover:bg-[var(--eco-surface-subtle)]">
                    <th scope="row" className="px-4 py-2.5 font-medium text-[var(--eco-text)]">
                      {label} {year}
                    </th>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatCarbon(point.energyKgCo2e, { unit: carbonUnit }).formatted}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatCarbon(point.printingKgCo2e, { unit: carbonUnit }).formatted}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {formatCarbon(point.totalKgCo2e, { unit: carbonUnit }).formatted}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
