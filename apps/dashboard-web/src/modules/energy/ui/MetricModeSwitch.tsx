'use client';

import type { EnergyMetricMode } from '../domain/types';

export interface MetricModeSwitchProps {
  readonly value: EnergyMetricMode;
  readonly onChange: (next: EnergyMetricMode) => void;
}

export function MetricModeSwitch({ value, onChange }: MetricModeSwitchProps) {
  return (
    <div className="flex flex-col gap-1 text-xs font-medium text-[var(--eco-text-muted)]">
      <span>Metric</span>
      <div
        role="radiogroup"
        aria-label="Energy impact metric"
        className="inline-flex rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface-muted)] p-0.5"
      >
        <button
          type="button"
          role="radio"
          aria-checked={value === 'co2'}
          onClick={() => onChange('co2')}
          className={
            value === 'co2'
              ? 'rounded-md bg-[var(--eco-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--eco-primary)] shadow-xs transition-colors'
              : 'rounded-md px-3 py-1.5 text-xs font-medium text-[var(--eco-text-muted)] transition-colors hover:text-[var(--eco-text)]'
          }
        >
          CO₂ Footprint
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={value === 'radioactive'}
          onClick={() => onChange('radioactive')}
          className={
            value === 'radioactive'
              ? 'rounded-md bg-[var(--eco-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--eco-amber)] shadow-xs transition-colors'
              : 'rounded-md px-3 py-1.5 text-xs font-medium text-[var(--eco-text-muted)] transition-colors hover:text-[var(--eco-text)]'
          }
        >
          Radioactive Waste
        </button>
      </div>
    </div>
  );
}
