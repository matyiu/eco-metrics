import type { TrendDirection } from './normalized-trend.js';

export interface EquivalenceDefinition {
  readonly id: string;
  readonly label: string;
  readonly unit: string;
  readonly kgCo2ePerUnit: number;
}

export interface ContextualEquivalence {
  readonly label: string;
  readonly value: number;
  readonly unit: string;
}

export interface ContextualTip {
  readonly tone: 'positive' | 'actionable' | 'neutral';
  readonly text: string;
}

export interface ContextualMessage {
  readonly equivalence: ContextualEquivalence;
  readonly tip: ContextualTip;
}

/**
 * Compact curated English seed (12 equivalences), structured to grow to 100+.
 */
export const EQUIVALENCE_SEED: readonly EquivalenceDefinition[] = [
  { id: 'car-km', label: 'driven in an average petrol car', unit: 'km', kgCo2ePerUnit: 0.17 },
  { id: 'mad-bcn-flight', label: 'equivalent to a Madrid–Barcelona flight', unit: 'flights', kgCo2ePerUnit: 65 },
  { id: 'trees-year', label: 'absorbed by mature trees in a year', unit: 'trees', kgCo2ePerUnit: 21 },
  { id: 'smartphone-charges', label: 'of full smartphone charging', unit: 'charges', kgCo2ePerUnit: 0.008 },
  { id: 'laptop-hours', label: 'of laptop charging', unit: 'hours', kgCo2ePerUnit: 0.025 },
  { id: 'led-bulb-hours', label: 'of a 10W LED bulb', unit: 'hours', kgCo2ePerUnit: 0.003 },
  { id: 'train-km', label: 'traveled by high-speed electric train', unit: 'km', kgCo2ePerUnit: 0.014 },
  { id: 'laundry-loads', label: 'of cold-water laundry', unit: 'loads', kgCo2ePerUnit: 0.6 },
  { id: 'coffee-cups', label: 'of brewed coffee', unit: 'cups', kgCo2ePerUnit: 0.05 },
  { id: 'kettle-boils', label: 'of full electric kettle heating', unit: 'boils', kgCo2ePerUnit: 0.07 },
  { id: 'streaming-hours', label: 'of HD video streaming', unit: 'hours', kgCo2ePerUnit: 0.036 },
  { id: 'dishwasher-cycles', label: 'of eco dishwasher use', unit: 'cycles', kgCo2ePerUnit: 0.45 },
];

/**
 * Compact curated non-punitive English tip bank (6 positive + 6 actionable),
 * structured to grow to 100+100 later.
 */
export const POSITIVE_TIPS: readonly string[] = [
  'Great momentum — your daily footprint is moving in the right direction. Keep encouraging sleep mode during breaks.',
  'Nice progress this month. Small team habits like double-sided printing add up to measurable savings.',
  'Your fleet is trending leaner than last month. Sharing these wins helps teams sustain lower energy use.',
  'Lower daily emissions reflect smarter energy habits across your devices. Keep celebrating those steady gains.',
  'Consistent progress — enabling automatic display dimming continues to deliver quiet, effortless savings.',
  'Well done! Maintaining efficient power profiles protects both battery longevity and your carbon footprint.',
];

export const ACTIONABLE_TIPS: readonly string[] = [
  'Emissions ticked up slightly this month. Enabling a 10-minute sleep timeout is an easy, low-friction win.',
  'Try encouraging default duplex and grayscale printing presets for internal drafts to save paper and ink.',
  'Lowering monitor brightness to 70% can noticeably trim daily energy use without sacrificing comfort.',
  'Remind hybrid teams to power down laptops and external docks before long weekends.',
  'Batching quick print jobs or reviewing documents digitally before printing helps reduce avoidable copies.',
  'Checking idle (AFK) power settings across meeting room displays is a great starting point for next week.',
];

export const ONBOARDING_TIP =
  'Once consolidated telemetry arrives for this period, you will see everyday equivalences and practical sustainability tips here.';

function deterministicIndex(seed: string, length: number): number {
  let hash = 0;
  for (let i = 0; i < length; i += 1) {
    // mix seed chars cleanly
    hash = (hash * 31 + seed.charCodeAt(i % seed.length)) >>> 0;
  }
  return hash % length;
}

export function buildContextualMessage(
  totalKgCo2e: number,
  direction: TrendDirection,
  month: string,
): ContextualMessage {
  if (direction === 'no-data' && totalKgCo2e <= 0) {
    return {
      equivalence: { label: 'equivalent activity recorded yet', value: 0, unit: 'km' },
      tip: { tone: 'neutral', text: ONBOARDING_TIP },
    };
  }

  const eq = EQUIVALENCE_SEED[deterministicIndex(`eq:${month}`, EQUIVALENCE_SEED.length)]!;
  const rawValue = totalKgCo2e / eq.kgCo2ePerUnit;
  const value = Math.round(rawValue * 100) / 100;

  if (direction === 'down' || direction === 'flat') {
    const text = POSITIVE_TIPS[deterministicIndex(`pos:${month}`, POSITIVE_TIPS.length)]!;
    return {
      equivalence: { label: eq.label, value, unit: eq.unit },
      tip: { tone: 'positive', text },
    };
  }

  if (direction === 'up') {
    const text = ACTIONABLE_TIPS[deterministicIndex(`act:${month}`, ACTIONABLE_TIPS.length)]!;
    return {
      equivalence: { label: eq.label, value, unit: eq.unit },
      tip: { tone: 'actionable', text },
    };
  }

  // Has current data but no previous baseline yet
  return {
    equivalence: { label: eq.label, value, unit: eq.unit },
    tip: {
      tone: 'neutral',
      text: 'This month sets your baseline. Next month you will see a normalized daily trend comparison.',
    },
  };
}
