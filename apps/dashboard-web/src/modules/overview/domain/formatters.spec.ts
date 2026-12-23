import { describe, expect, it } from 'vitest';
import { formatMetricValue, formatTrendPercent, formatUnitLabel } from './formatters';

describe('overview formatters', () => {
  it('formats metric values according to magnitude and locale', () => {
    expect(formatMetricValue(12.345, 'en-US')).toBe('12.35');
    expect(formatMetricValue(1234.56, 'en-US')).toBe('1,234.6');
  });

  it('formats trend percentages without punitive wording', () => {
    expect(formatTrendPercent(-12.4, 'en-US')).toBe('-12.4% vs. prev. month');
    expect(formatTrendPercent(8.2, 'en-US')).toBe('+8.2% vs. prev. month');
    expect(formatTrendPercent(0, 'en-US')).toBe('0.0% vs. prev. month');
    expect(formatTrendPercent(null, 'en-US')).toBe('No prior baseline');
  });

  it('formats units consistently', () => {
    expect(formatUnitLabel('kgCO2e')).toBe('kgCO₂e');
    expect(formatUnitLabel('mg')).toBe('mg');
  });
});
