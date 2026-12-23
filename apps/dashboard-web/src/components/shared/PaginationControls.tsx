'use client';

export interface PaginationControlsProps {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly onPageChange: (nextPage: number) => void;
  readonly loading?: boolean;
}

export function PaginationControls({
  page,
  limit,
  total,
  onPageChange,
  loading = false,
}: PaginationControlsProps) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);

  return (
    <nav
      aria-label="Table pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--eco-border)] px-6 py-3.5 text-xs text-[var(--eco-text-muted)]"
    >
      <span>
        Showing <strong className="font-semibold text-[var(--eco-text)] tabular-nums">{start}</strong>–
        <strong className="font-semibold text-[var(--eco-text)] tabular-nums">{end}</strong> of{' '}
        <strong className="font-semibold text-[var(--eco-text)] tabular-nums">{total}</strong>
      </span>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={loading || page <= 1}
          className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface)] px-3 py-1.5 font-semibold text-[var(--eco-text)] transition-colors hover:bg-[var(--eco-surface-muted)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Previous
        </button>
        <span className="tabular-nums">
          Page <strong className="font-semibold text-[var(--eco-text)]">{page}</strong> of{' '}
          <strong className="font-semibold text-[var(--eco-text)]">{totalPages}</strong>
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={loading || page >= totalPages}
          className="rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface)] px-3 py-1.5 font-semibold text-[var(--eco-text)] transition-colors hover:bg-[var(--eco-surface-muted)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Next
        </button>
      </div>
    </nav>
  );
}
