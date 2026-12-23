'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@/components/shared/Icons';

export interface PeriodPickerProps {
  readonly month: string; // YYYY-MM
  readonly year: string; // YYYY
  readonly showYearSelector?: boolean;
  readonly onMonthChange: (month: string) => void;
  readonly onYearChange: (year: string) => void;
}

const MONTH_OPTIONS = [
  { value: '01', short: 'Jan', label: 'January' },
  { value: '02', short: 'Feb', label: 'February' },
  { value: '03', short: 'Mar', label: 'March' },
  { value: '04', short: 'Apr', label: 'April' },
  { value: '05', short: 'May', label: 'May' },
  { value: '06', short: 'Jun', label: 'June' },
  { value: '07', short: 'Jul', label: 'July' },
  { value: '08', short: 'Aug', label: 'August' },
  { value: '09', short: 'Sep', label: 'September' },
  { value: '10', short: 'Oct', label: 'October' },
  { value: '11', short: 'Nov', label: 'November' },
  { value: '12', short: 'Dec', label: 'December' },
] as const;

const YEAR_OPTIONS = ['2024', '2025', '2026', '2027'] as const;

function shiftMonth(month: string, delta: number): { month: string; year: string } {
  const [yStr, mStr] = month.split('-');
  const y = Number(yStr) || 2026;
  const m = Number(mStr) || 1;
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  const nextYear = String(date.getUTCFullYear());
  const nextMonth = String(date.getUTCMonth() + 1).padStart(2, '0');
  return { year: nextYear, month: `${nextYear}-${nextMonth}` };
}

export function PeriodPicker({
  month,
  year,
  showYearSelector = true,
  onMonthChange,
  onYearChange,
}: PeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const [draftYear, setDraftYear] = useState(year);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const monthPart = month.slice(5, 7) || '01';
  const currentMonthLabel =
    MONTH_OPTIONS.find((opt) => opt.value === monthPart)?.label ?? monthPart;

  const yearOptionsList = YEAR_OPTIONS.includes(year as (typeof YEAR_OPTIONS)[number])
    ? [...YEAR_OPTIONS]
    : [...YEAR_OPTIONS, year].sort();

  useEffect(() => {
    setDraftYear(year);
  }, [year]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleStepMonth = (delta: number) => {
    const next = shiftMonth(month, delta);
    if (next.year !== year) {
      onYearChange(next.year);
    }
    onMonthChange(next.month);
  };

  const handleSelectMonth = (nextMonthValue: string) => {
    if (draftYear !== year) {
      onYearChange(draftYear);
    }
    onMonthChange(`${draftYear}-${nextMonthValue}`);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleSelectYear = (nextYear: string) => {
    setDraftYear(nextYear);
    onYearChange(nextYear);
    onMonthChange(`${nextYear}-${monthPart}`);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <div
        role="group"
        aria-label="Reporting period"
        className="inline-flex items-center rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-0.5 shadow-2xs"
      >
        <button
          type="button"
          onClick={() => handleStepMonth(-1)}
          aria-label="Previous month"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--eco-text-secondary)] transition-colors hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)]"
        >
          <ChevronLeftIcon className="h-4 w-4" />
        </button>

        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            setDraftYear(year);
            setOpen((prev) => !prev);
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Change reporting period, currently ${currentMonthLabel} ${year}`}
          className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${
            open
              ? 'bg-[var(--eco-primary-soft)] text-[var(--eco-primary)]'
              : 'text-[var(--eco-text)] hover:bg-[var(--eco-surface-muted)]'
          }`}
        >
          <CalendarIcon className="h-3.5 w-3.5 text-[var(--eco-primary)]" />
          <span>{currentMonthLabel}</span>
          <span className="font-medium text-[var(--eco-text-muted)] tabular-nums">{year}</span>
          <ChevronDownIcon
            className={`h-3.5 w-3.5 text-[var(--eco-text-muted)] transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => handleStepMonth(1)}
          aria-label="Next month"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--eco-text-secondary)] transition-colors hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)]"
        >
          <ChevronRightIcon className="h-4 w-4" />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Select month and year"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-72 rounded-2xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-4 shadow-xl"
        >
          {/* Year selector row */}
          <div className="mb-3.5 flex items-center justify-between gap-2 border-b border-[var(--eco-border)] pb-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
              Year
            </span>
            {showYearSelector ? (
              <div role="group" aria-label="Select year" className="inline-flex gap-1">
                {yearOptionsList.map((option) => {
                  const active = option === draftYear;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectYear(option)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
                        active
                          ? 'bg-[var(--eco-primary)] text-white shadow-2xs'
                          : 'text-[var(--eco-text-secondary)] hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)]'
                      }`}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="rounded-lg bg-[var(--eco-surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--eco-text)] tabular-nums">
                {year}
              </span>
            )}
          </div>

          {/* Month grid */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--eco-text-muted)]">
              Month
            </p>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Select month">
              {MONTH_OPTIONS.map((option) => {
                const isSelected = option.value === monthPart && draftYear === year;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${option.label} ${draftYear}`}
                    onClick={() => handleSelectMonth(option.value)}
                    className={`rounded-xl px-2 py-2 text-xs font-semibold transition-all ${
                      isSelected
                        ? 'bg-[var(--eco-primary)] text-white shadow-2xs'
                        : 'border border-transparent bg-[var(--eco-surface-subtle)] text-[var(--eco-text-secondary)] hover:border-[var(--eco-primary-border)] hover:bg-[var(--eco-primary-soft)] hover:text-[var(--eco-primary)]'
                    }`}
                  >
                    {option.short}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
