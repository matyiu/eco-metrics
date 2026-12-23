export function formatMetricValue(value: number, locale?: string): string {
  const maximumFractionDigits = Math.abs(value) >= 100 ? 1 : 2;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  }).format(value);
}

export function formatInteger(value: number, locale?: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function formatHours(hours: number, locale?: string): string {
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(hours)} h`;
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

export function formatUnitLabel(unit: 'kgCO2e' | 'mg' | 'kWh' | 'pages'): string {
  if (unit === 'kgCO2e') return 'kgCO₂e';
  if (unit === 'mg') return 'mg';
  if (unit === 'kWh') return 'kWh';
  return 'pages';
}

export function getCurrentUtcMonthAndYear(): { month: string; year: string } {
  const now = new Date();
  const year = String(now.getUTCFullYear());
  const monthNumber = String(now.getUTCMonth() + 1).padStart(2, '0');
  return { month: `${year}-${monthNumber}`, year };
}
