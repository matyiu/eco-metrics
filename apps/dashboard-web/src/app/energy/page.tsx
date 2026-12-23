'use client';

import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { getCurrentUtcMonthAndYear } from '@/components/shared/formatters';

const DEFAULT_TENANT_ID = process.env['NEXT_PUBLIC_DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';

export default function EnergyPage() {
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
      title="Energy"
      description="Electricity consumption, multi-country carbon and radioactive waste impact, and Top 100 devices."
      showYearSelector={false}
    >
      <div className="rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface)] p-8 text-center text-sm text-[var(--eco-text-muted)]">
        Energy telemetry module loading…
      </div>
    </AppShell>
  );
}
