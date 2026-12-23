import type { EnergyMetricMode } from '../domain/types';

export const METRIC_PREFERENCE_STORAGE_KEY = 'eco-metrics:energy-metric-mode';

export function readMetricPreference(storage?: Pick<Storage, 'getItem'>): EnergyMetricMode {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const value = target?.getItem(METRIC_PREFERENCE_STORAGE_KEY);
    return value === 'radioactive' ? 'radioactive' : 'co2';
  } catch {
    return 'co2';
  }
}

export function writeMetricPreference(
  mode: EnergyMetricMode,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    target?.setItem(METRIC_PREFERENCE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
