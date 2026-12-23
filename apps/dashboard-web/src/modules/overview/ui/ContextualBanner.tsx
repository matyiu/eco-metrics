'use client';

import Link from 'next/link';
import {
  ArrowRightIcon,
  LightbulbIcon,
  SparklesIcon,
} from '@/components/shared/Icons';
import { formatMetricValue } from '../domain/formatters';
import type { ContextualMessage } from '../domain/types';

export interface ContextualBannerProps {
  readonly message: ContextualMessage | null;
  readonly loading: boolean;
  readonly actionHref?: string;
  readonly actionLabel?: string;
}

export function ContextualBanner({
  message,
  loading,
  actionHref,
  actionLabel,
}: ContextualBannerProps) {
  if (loading) {
    return (
      <section
        aria-label="Contextual equivalence and tips"
        aria-busy="true"
        className="animate-pulse rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-5"
      >
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-[var(--eco-surface-muted)]" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-64 rounded bg-[var(--eco-surface-muted)]" />
            <div className="h-3.5 w-3/4 rounded bg-[var(--eco-surface-muted)]" />
          </div>
        </div>
      </section>
    );
  }

  if (!message) {
    return null;
  }

  const { tone, text } = message.tip;

  const containerStyles =
    tone === 'positive'
      ? 'border-[var(--eco-primary-border)] bg-[var(--eco-primary-soft)]'
      : tone === 'actionable'
        ? 'border-[var(--eco-amber-border)] bg-[var(--eco-amber-soft)]'
        : 'border-[var(--eco-border)] bg-[var(--eco-surface)]';

  const iconBoxStyles =
    tone === 'positive'
      ? 'bg-[var(--eco-primary)] text-white'
      : tone === 'actionable'
        ? 'bg-[var(--eco-amber)] text-white'
        : 'bg-[var(--eco-surface-muted)] text-[var(--eco-text-secondary)]';

  const badgeStyles =
    tone === 'positive'
      ? 'bg-white/80 text-[var(--eco-primary)] border border-[var(--eco-primary-border)]'
      : tone === 'actionable'
        ? 'bg-white/85 text-[var(--eco-amber)] border border-[var(--eco-amber-border)]'
        : 'bg-[var(--eco-surface-muted)] text-[var(--eco-text-secondary)] border border-[var(--eco-border)]';

  const ctaStyles =
    tone === 'positive'
      ? 'bg-[var(--eco-primary)] text-white hover:bg-[var(--eco-primary-hover)]'
      : tone === 'actionable'
        ? 'bg-[var(--eco-amber)] text-white hover:bg-[var(--eco-amber-hover)]'
        : 'bg-[var(--eco-text)] text-white hover:opacity-90';

  const badgeLabel =
    tone === 'positive'
      ? 'On track'
      : tone === 'actionable'
        ? 'Recommended action'
        : 'Getting started';

  const Icon = tone === 'actionable' ? LightbulbIcon : SparklesIcon;

  return (
    <section
      aria-label="Contextual equivalence and tips"
      className={`rounded-2xl border p-5 shadow-2xs ${containerStyles}`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-2xs ${iconBoxStyles}`}
            aria-hidden="true"
          >
            <Icon className="h-4.5 w-4.5" />
          </span>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badgeStyles}`}
              >
                {badgeLabel}
              </span>
              <p className="text-sm font-semibold text-[var(--eco-text)]">
                That&apos;s roughly{' '}
                <span className="tabular-nums underline decoration-current/25 underline-offset-2">
                  {formatMetricValue(message.equivalence.value)} {message.equivalence.unit}
                </span>{' '}
                {message.equivalence.label}.
              </p>
            </div>
            <p className="text-sm leading-relaxed text-[var(--eco-text-secondary)]">{text}</p>
          </div>
        </div>

        {actionHref && actionLabel && (
          <Link
            href={actionHref}
            className={`inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl px-4 py-2.5 text-xs font-semibold shadow-2xs transition-colors sm:self-center ${ctaStyles}`}
          >
            <span>{actionLabel}</span>
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </section>
  );
}
