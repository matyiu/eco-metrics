import { describe, expect, it } from 'vitest';
import {
  METRIC_PREFERENCE_STORAGE_KEY,
  readMetricPreference,
  writeMetricPreference,
} from './metric-preference';

describe('metric-preference', () => {
  it('defaults to co2 when storage is empty or unavailable', () => {
    const emptyStorage = { getItem: () => null };
    expect(readMetricPreference(emptyStorage)).toBe('co2');
    expect(readMetricPreference({ getItem: () => 'invalid' })).toBe('co2');
  });

  it('persists and reads radioactive preference cleanly', () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    writeMetricPreference('radioactive', fakeStorage);
    expect(store.get(METRIC_PREFERENCE_STORAGE_KEY)).toBe('radioactive');
    expect(readMetricPreference(fakeStorage)).toBe('radioactive');

    writeMetricPreference('co2', fakeStorage);
    expect(readMetricPreference(fakeStorage)).toBe('co2');
  });
});
