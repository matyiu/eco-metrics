'use client';

import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { formatMetricValue } from '../domain/formatters';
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

  const hasAnyValue = series.some((point) => point.totalKgCo2e > 0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || loading || !hasAnyValue) {
      return;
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
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const first = items[0] as { axisValueLabel?: string };
          let total = 0;
          const lines = items.map((item) => {
            const entry = item as { seriesName: string; value: number; marker: string };
            total += Number(entry.value ?? 0);
            return `${entry.marker} ${entry.seriesName}: <strong>${formatMetricValue(entry.value)} kgCO₂e</strong>`;
          });
          lines.push(
            `<div style="margin-top:4px;border-top:1px solid #e5e7eb;padding-top:4px;">Total: <strong>${formatMetricValue(total)} kgCO₂e</strong></div>`,
          );
          return `<div style="font-size:12px;"><div style="font-weight:600;margin-bottom:4px;">${first.axisValueLabel ?? ''} ${year}</div>${lines.join('<br/>')}</div>`;
        },
      },
      legend: {
        bottom: 0,
        textStyle: { color: '#52665b', fontSize: 12 },
      },
      grid: {
        left: 16,
        right: 16,
        top: 36,
        bottom: 44,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#dce5df' } },
        axisLabel: { color: '#52665b', fontSize: 12 },
      },
      yAxis: {
        type: 'value',
        name: 'kgCO₂e',
        nameGap: 14,
        nameTextStyle: { color: '#52665b', fontSize: 11 },
        splitLine: { lineStyle: { color: '#eff4f1' } },
        axisLabel: {
          color: '#52665b',
          fontSize: 12,
          formatter: (val: number) => formatMetricValue(val),
        },
      },
      series: [
        {
          name: 'Energy',
          type: 'bar',
          stack: 'emissions',
          itemStyle: { color: '#147a52', borderRadius: [0, 0, 2, 2] },
          barMaxWidth: 36,
          data: series.map((point) => point.energyKgCo2e),
        },
        {
          name: 'Printing',
          type: 'bar',
          stack: 'emissions',
          itemStyle: { color: '#5ba898', borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 36,
          data: series.map((point) => point.printingKgCo2e),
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
  }, [series, year, loading, hasAnyValue]);

  return (
    <section
      aria-label="Annual monthly emissions chart"
      className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-[var(--eco-text)]">
            Monthly Carbon Footprint ({year})
          </h3>
          <p className="text-xs text-[var(--eco-text-muted)]">
            Energy vs. Printing emissions stacked by month (kgCO₂e)
          </p>
        </div>
      </div>

      {loading ? (
        <div
          aria-busy="true"
          className="mt-6 h-72 w-full animate-pulse rounded-lg bg-[var(--eco-surface-muted)]"
        />
      ) : !hasAnyValue ? (
        <div className="mt-6 flex h-72 items-center justify-center rounded-lg border border-dashed border-[var(--eco-border)] bg-[var(--eco-surface-muted)]">
          <p className="text-sm text-[var(--eco-text-muted)]">
            No emissions recorded yet for {year}.
          </p>
        </div>
      ) : (
        <div ref={containerRef} className="mt-6 h-72 w-full" />
      )}
    </section>
  );
}
