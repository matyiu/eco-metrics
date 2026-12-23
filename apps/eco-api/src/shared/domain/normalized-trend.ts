export type TrendDirection = 'up' | 'down' | 'flat' | 'no-data';

export interface NormalizedTrend {
  readonly currentDailyRate: number;
  readonly previousDailyRate: number;
  readonly deltaPercent: number | null;
  readonly direction: TrendDirection;
}

export function getDaysInMonth(month: string): number {
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthStr); // 1..12
  return new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
}

export function getElapsedDaysInMonth(month: string, now: Date): number {
  const currentUtcMonth = now.toISOString().slice(0, 7);
  const totalDays = getDaysInMonth(month);

  if (month === currentUtcMonth) {
    return Math.min(totalDays, Math.max(1, now.getUTCDate()));
  }

  return totalDays;
}

export function getPreviousMonth(month: string): string {
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthStr); // 1..12
  const date = new Date(Date.UTC(year, monthIndex - 2, 1));
  return date.toISOString().slice(0, 7);
}

export function calculateNormalizedTrend(
  currentTotal: number,
  previousTotal: number,
  month: string,
  now: Date,
): NormalizedTrend {
  const elapsedDays = getElapsedDaysInMonth(month, now);
  const prevMonth = getPreviousMonth(month);
  const prevDays = getDaysInMonth(prevMonth);

  const currentDailyRate = currentTotal / elapsedDays;
  const previousDailyRate = previousTotal / prevDays;

  if (previousDailyRate <= 0) {
    return {
      currentDailyRate: round4(currentDailyRate),
      previousDailyRate: 0,
      deltaPercent: null,
      direction: 'no-data',
    };
  }

  const rawDelta = ((currentDailyRate - previousDailyRate) / previousDailyRate) * 100;
  const deltaPercent = round2(rawDelta);

  let direction: TrendDirection = 'flat';
  if (deltaPercent > 0.05) {
    direction = 'up';
  } else if (deltaPercent < -0.05) {
    direction = 'down';
  }

  return {
    currentDailyRate: round4(currentDailyRate),
    previousDailyRate: round4(previousDailyRate),
    deltaPercent,
    direction,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
