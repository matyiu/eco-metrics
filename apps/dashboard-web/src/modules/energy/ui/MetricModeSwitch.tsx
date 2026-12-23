'use client';

import { AlertTriangleIcon, GlobeIcon } from '@/components/shared/Icons';
import type { EnergyMetricMode } from '../domain/types';

export interface MetricModeSwitchProps {
  readonly value: EnergyMetricMode;
  readonly onChange: (next: EnergyMetricMode) => void;
}

export function MetricModeSwitch({ value, onChange }: MetricModeSwitchProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Energy impact metric"
      className="inline-flex rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-muted)] p-1 shadow-2xs"
    >
      <button
        type="button"
        role="radio"
        aria-checked={value === 'co2'}
        onClick={() => onChange('co2')}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
          value === 'co2'
            ? 'bg-[var(--eco-surface)] text-[var(--eco-primary)] shadow-2xs'
            : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
        }`}
      >
        <GlobeIcon className="h-3.5 w-3.5" />
        CO₂ Footprint
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={value === 'radioactive'}
        onClick={() => onChange('radioactive')}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
          value === 'radioactive'
            ? 'bg-[var(--eco-surface)] text-[var(--eco-amber)] shadow-2xs'
            : 'text-[var(--eco-text-muted)] hover:text-[var(--eco-text)]'
        }`}
      >
        <AlertTriangleIcon className="h-3.5 w-3.5" />
        Radioactive Waste
      </button>
    </div>
  );
}
