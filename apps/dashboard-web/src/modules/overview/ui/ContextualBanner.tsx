'use client';

import { formatMetricValue } from '../domain/formatters';
import type { ContextualMessage } from '../domain/types';

export interface ContextualBannerProps {
  readonly message: ContextualMessage | null;
  readonly loading: boolean;
}

export function ContextualBanner({ message, loading }: ContextualBannerProps) {
  if (loading) {
    return (
      <section
        aria-label="Contextual equivalence and tips"
        aria-busy="true"
        className="animate-pulse rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-5"
      >
        <div className="h-4 w-64 rounded bg-[var(--eco-surface-muted)]" />
        <div className="mt-2.5 h-3.5 w-3/4 rounded bg-[var(--eco-surface-muted)]" />
      </section>
    );
  }

  if (!message) {
    return null;
  }

  const { tone, text } = message.tip;

  const containerStyles =
    tone === 'positive'
      ? 'border-[var(--eco-primary)]/25 bg-[var(--eco-primary-soft)]'
      : tone === 'actionable'
        ? 'border-[var(--eco-amber)]/30 bg-[var(--eco-amber-soft)]'
        : 'border-[var(--eco-border)] bg-[var(--eco-surface)]';

  const badgeStyles =
    tone === 'positive'
      ? 'bg-[var(--eco-primary)] text-white'
      : tone === 'actionable'
        ? 'bg-[var(--eco-amber)] text-white'
        : 'bg-[var(--eco-surface-muted)] text-[var(--eco-text-muted)]';

  const badgeLabel =
    tone === 'positive' ? 'Keep it up' : tone === 'actionable' ? 'Actionable tip' : 'Getting started';

  return (
    <section
      aria-label="Contextual equivalence and tips"
      className={`rounded-xl border p-5 ${containerStyles}`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeStyles}`}
        >
          {badgeLabel}
        </span>
        <p className="text-sm font-medium text-[var(--eco-text)]">
          That&apos;s roughly{' '}
          <strong className="font-semibold">
            {formatMetricValue(message.equivalence.value)} {message.equivalence.unit}
          </strong>{' '}
          {message.equivalence.label}.
        </p>
      </div>
      <p className="mt-2 text-sm text-[var(--eco-text-muted)]">{text}</p>
    </section>
  );
}
