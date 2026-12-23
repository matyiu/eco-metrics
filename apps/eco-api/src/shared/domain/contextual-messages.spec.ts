import { describe, expect, it } from 'vitest';
import {
  ACTIONABLE_TIPS,
  buildContextualMessage,
  POSITIVE_TIPS,
} from './contextual-messages.js';

describe('contextual-messages', () => {
  it('returns positive reinforcement when trend is down or flat', () => {
    const down = buildContextualMessage(17, 'down', '2026-12');
    const flat = buildContextualMessage(17, 'flat', '2026-12');

    expect(down.tip.tone).toBe('positive');
    expect(POSITIVE_TIPS).toContain(down.tip.text);
    expect(down.equivalence.value).toBeGreaterThan(0);

    expect(flat.tip.tone).toBe('positive');
  });

  it('returns constructive actionable tips when trend is up', () => {
    const up = buildContextualMessage(34, 'up', '2026-12');

    expect(up.tip.tone).toBe('actionable');
    expect(ACTIONABLE_TIPS).toContain(up.tip.text);
    expect(up.equivalence.value).toBeGreaterThan(0);
  });

  it('returns neutral onboarding message when there is no data', () => {
    const empty = buildContextualMessage(0, 'no-data', '2026-12');

    expect(empty.tip.tone).toBe('neutral');
    expect(empty.equivalence.value).toBe(0);
  });

  it('is deterministic for the same month and footprint', () => {
    const first = buildContextualMessage(25, 'down', '2026-10');
    const second = buildContextualMessage(25, 'down', '2026-10');

    expect(first).toEqual(second);
  });
});
