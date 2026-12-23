import type { TrendDirection } from './normalized-trend.js';

export type ContextualMetricKind = 'total' | 'printing' | 'co2' | 'radioactive';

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

const PRINTING_POSITIVE_TIPS: readonly string[] = [
  'Paper habits are moving in the right direction — fewer pages printed per day keeps your printing footprint light.',
  'Great teamwork on reducing avoidable print jobs. Default duplex settings continue to pay off.',
  'Nice progress! Sharing quick digital review workflows is helping cut unnecessary color and draft prints.',
];

const PRINTING_ACTIONABLE_TIPS: readonly string[] = [
  'Printing ticked up slightly. Setting grayscale and double-sided as the default preset is a quick win.',
  'Encourage a brief digital preview before printing multi-page decks or spreadsheets.',
  'Batching print jobs and consolidating handouts reduces both paper volume and toner waste.',
];

const RADIOACTIVE_POSITIVE_TIPS: readonly string[] = [
  'Great progress — lower electricity demand also reduces radioactive waste intensity across nuclear-heavy grids.',
  'Steady gains! Trimming idle (AFK) consumption directly cuts both energy demand and radioactive waste.',
];

const RADIOACTIVE_ACTIONABLE_TIPS: readonly string[] = [
  'Radioactive waste ticked up slightly with higher electricity usage. Enabling shorter sleep timeouts helps reduce total kWh.',
  'Lowering monitor brightness and shutting down idle docks are easy ways to trim electricity draw across every region.',
];

export const ONBOARDING_TIP =
  'Once consolidated telemetry arrives for this period, you will see everyday equivalences and practical sustainability tips here.';

function deterministicIndex(seed: string, length: number): number {
  let hash = 0;
  for (let i = 0; i < length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i % seed.length)) >>> 0;
  }
  return hash % length;
}

function selectTipPool(
  tone: 'positive' | 'actionable',
  metric: ContextualMetricKind,
): readonly string[] {
  if (metric === 'printing') {
    return tone === 'positive' ? PRINTING_POSITIVE_TIPS : PRINTING_ACTIONABLE_TIPS;
  }
  if (metric === 'radioactive') {
    return tone === 'positive' ? RADIOACTIVE_POSITIVE_TIPS : RADIOACTIVE_ACTIONABLE_TIPS;
  }
  return tone === 'positive' ? POSITIVE_TIPS : ACTIONABLE_TIPS;
}

export function buildContextualMessage(
  value: number,
  direction: TrendDirection,
  month: string,
  metric: ContextualMetricKind = 'total',
): ContextualMessage {
  if (direction === 'no-data' && value <= 0) {
    return {
      equivalence: {
        label: 'equivalent activity recorded yet',
        value: 0,
        unit: metric === 'radioactive' ? 'mg' : 'km',
      },
      tip: { tone: 'neutral', text: ONBOARDING_TIP },
    };
  }

  const equivalence: ContextualEquivalence =
    metric === 'radioactive'
      ? {
          label: 'of high-level radioactive waste equivalent (approx. 1 mg per 5 kWh nuclear mix)',
          value: Math.round(value * 100) / 100,
          unit: 'mg',
        }
      : (() => {
          const eq = EQUIVALENCE_SEED[deterministicIndex(`eq:${month}`, EQUIVALENCE_SEED.length)]!;
          return {
            label: eq.label,
            value: Math.round((value / eq.kgCo2ePerUnit) * 100) / 100,
            unit: eq.unit,
          };
        })();

  if (direction === 'down' || direction === 'flat') {
    const pool = selectTipPool('positive', metric);
    const text = pool[deterministicIndex(`pos:${metric}:${month}`, pool.length)]!;
    return {
      equivalence,
      tip: { tone: 'positive', text },
    };
  }

  if (direction === 'up') {
    const pool = selectTipPool('actionable', metric);
    const text = pool[deterministicIndex(`act:${metric}:${month}`, pool.length)]!;
    return {
      equivalence,
      tip: { tone: 'actionable', text },
    };
  }

  return {
    equivalence,
    tip: {
      tone: 'neutral',
      text: 'This month sets your baseline. Next month you will see a normalized daily trend comparison.',
    },
  };
}
