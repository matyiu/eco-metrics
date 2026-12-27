export interface FormattedQuantity<U extends string = string> {
  readonly value: number;
  readonly formatted: string;
  readonly unit: U;
  readonly text: string;
}

export type CarbonUnit = 'gCO₂e' | 'kgCO₂e';
export type WasteUnit = 'mg' | 'g' | 'kg';
export type EnergyUnit = 'Wh' | 'kWh';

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

export function formatHours(hours: number): string {
  const totalMinutes = Math.round(Math.max(0, hours) * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function resolveCarbonUnit(maxKg: number): CarbonUnit {
  return Math.abs(maxKg) < 1 ? 'gCO₂e' : 'kgCO₂e';
}

export function convertCarbon(kgValue: number, unit: CarbonUnit): number {
  return unit === 'gCO₂e' ? kgValue * 1000 : kgValue;
}

export function formatCarbon(
  kgValue: number,
  options?: { readonly unit?: CarbonUnit; readonly locale?: string },
): FormattedQuantity<CarbonUnit> {
  const unit = options?.unit ?? resolveCarbonUnit(kgValue);
  const value = convertCarbon(kgValue, unit);
  const formatted = formatMetricValue(value, options?.locale);
  return { value, formatted, unit, text: `${formatted} ${unit}` };
}

export function resolveWasteUnit(maxMg: number): WasteUnit {
  const abs = Math.abs(maxMg);
  if (abs >= 1_000_000) return 'kg';
  if (abs >= 1_000) return 'g';
  return 'mg';
}

export function convertWaste(mgValue: number, unit: WasteUnit): number {
  if (unit === 'kg') return mgValue / 1_000_000;
  if (unit === 'g') return mgValue / 1_000;
  return mgValue;
}

export function formatWaste(
  mgValue: number,
  options?: { readonly unit?: WasteUnit; readonly locale?: string },
): FormattedQuantity<WasteUnit> {
  const unit = options?.unit ?? resolveWasteUnit(mgValue);
  const value = convertWaste(mgValue, unit);
  const formatted = formatMetricValue(value, options?.locale);
  return { value, formatted, unit, text: `${formatted} ${unit}` };
}

export function resolveEnergyUnit(maxKwh: number): EnergyUnit {
  return Math.abs(maxKwh) < 1 ? 'Wh' : 'kWh';
}

export function convertEnergy(kwhValue: number, unit: EnergyUnit): number {
  return unit === 'Wh' ? kwhValue * 1000 : kwhValue;
}

export function formatEnergy(
  kwhValue: number,
  options?: { readonly unit?: EnergyUnit; readonly locale?: string },
): FormattedQuantity<EnergyUnit> {
  const unit = options?.unit ?? resolveEnergyUnit(kwhValue);
  const value = convertEnergy(kwhValue, unit);
  const formatted = formatMetricValue(value, options?.locale);
  return { value, formatted, unit, text: `${formatted} ${unit}` };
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
