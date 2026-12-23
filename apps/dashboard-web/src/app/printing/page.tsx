'use client';

import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { getCurrentUtcMonthAndYear } from '@/components/shared/formatters';

const DEFAULT_TENANT_ID = process.env['NEXT_PUBLIC_DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';

export default function PrintingPage() {
  const initial = getCurrentUtcMonthAndYear();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);

  return (
    <AppShell
      tenantId={DEFAULT_TENANT_ID}
      month={month}
      year={year}
      onMonthChange={setMonth}
      onYearChange={setYear}
      title="Printed Copies"
      description="Monthly printing volume, carbon footprint, annual history, and Top 100 printers and users."
    >
      <div className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-8 text-center text-sm text-[var(--eco-text-muted)]">
        Printed Copies telemetry module loading…
      </div>
    </AppShell>
  );
}
