export function formatMetricValue(value: number, locale?: string): string {
  const maximumFractionDigits = Math.abs(value) >= 100 ? 1 : 2;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  }).format(value);
}

export function formatTrendPercent(deltaPercent: number | null, locale?: string): string {
  if (deltaPercent === null) return 'No prior baseline';
  const absFormatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(deltaPercent));

  if (deltaPercent > 0.05) return `+${absFormatted}% vs. prev. month`;
  if (deltaPercent < -0.05) return `-${absFormatted}% vs. prev. month`;
  return '0.0% vs. prev. month';
}

export function formatUnitLabel(unit: 'kgCO2e' | 'mg'): string {
  return unit === 'kgCO2e' ? 'kgCO₂e' : 'mg';
}
