'use client';

import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { formatMetricValue } from '@/components/shared/formatters';
import type { DailyEnergyPoint, EnergyMetricMode } from '../domain/types';

export interface DailyEnergyChartProps {
  readonly month: string; // YYYY-MM
  readonly mode: EnergyMetricMode;
  readonly series: readonly DailyEnergyPoint[];
  readonly loading: boolean;
}

export function DailyEnergyChart({ month, mode, series, loading }: DailyEnergyChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isCo2 = mode === 'co2';
  const unitLabel = isCo2 ? 'kgCO₂e' : 'mg';
  const barColor = isCo2 ? '#147a52' : '#b4690e';
  const hasAnyValue = series.some((point) =>
    isCo2 ? point.kgCo2e > 0 : point.mgRadioactive > 0 || point.totalKwh > 0,
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || loading || !hasAnyValue) {
      return;
    }

    const chart = echarts.init(container);
    const labels = series.map((point) => point.date.slice(8, 10));
    const values = series.map((point) => (isCo2 ? point.kgCo2e : point.mgRadioactive));

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const entry = items[0] as { dataIndex?: number; marker?: string };
          const point = series[entry.dataIndex ?? 0];
          if (!point) return '';
          const value = isCo2 ? point.kgCo2e : point.mgRadioactive;
          return `<div style="font-size:12px;">
            <div style="font-weight:600;margin-bottom:4px;">${point.date}</div>
            ${entry.marker ?? ''} ${isCo2 ? 'Carbon Footprint' : 'Radioactive Waste'}: <strong>${formatMetricValue(value)} ${unitLabel}</strong><br/>
            Electricity: <strong>${formatMetricValue(point.totalKwh)} kWh</strong>
          </div>`;
        },
      },
      grid: {
        left: 16,
        right: 16,
        top: 32,
        bottom: 28,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#dce5df' } },
        axisLabel: { color: '#52665b', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: unitLabel,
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
          name: isCo2 ? 'Carbon Footprint' : 'Radioactive Waste',
          type: 'bar',
          itemStyle: { color: barColor, borderRadius: [4, 4, 0, 0] },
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
  }, [series, isCo2, unitLabel, barColor, loading, hasAnyValue]);

  return (
    <section
      aria-label="Daily energy impact chart"
      className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-6 shadow-xs"
    >
      <div>
        <h3 className="text-base font-semibold text-[var(--eco-text)]">
          Daily {isCo2 ? 'Carbon Footprint' : 'Radioactive Waste'} ({month})
        </h3>
        <p className="text-xs text-[var(--eco-text-muted)]">
          Day-by-day energy impact in {unitLabel} — switch metrics anytime with zero reload
        </p>
      </div>

      {loading ? (
        <div
          aria-busy="true"
          className="mt-6 h-72 w-full animate-pulse rounded-lg bg-[var(--eco-surface-muted)]"
        />
      ) : !hasAnyValue ? (
        <div className="mt-6 flex h-72 items-center justify-center rounded-lg border border-dashed border-[var(--eco-border)] bg-[var(--eco-surface-muted)]">
          <p className="text-sm text-[var(--eco-text-muted)]">
            No energy telemetry recorded yet for {month}.
          </p>
        </div>
      ) : (
        <div ref={containerRef} className="mt-6 h-72 w-full" />
      )}
    </section>
  );
}
