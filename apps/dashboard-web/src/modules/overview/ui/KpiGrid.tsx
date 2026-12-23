'use client';

import type { OverviewResponse } from '../domain/types';
import { KpiCard } from './KpiCard';

export interface KpiGridProps {
  readonly kpis: OverviewResponse['kpis'] | null;
  readonly loading: boolean;
}

export function KpiGrid({ kpis, loading }: KpiGridProps) {
  return (
    <section
      aria-label="Key environmental indicators"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <KpiCard
        title="Total Carbon Footprint"
        metric={kpis?.totalKgCo2e ?? null}
        unit="kgCO2e"
        loading={loading}
      />
      <KpiCard
        title="Printing Footprint"
        metric={kpis?.printingKgCo2e ?? null}
        unit="kgCO2e"
        loading={loading}
      />
      <KpiCard
        title="Energy Footprint"
        metric={kpis?.energyKgCo2e ?? null}
        unit="kgCO2e"
        loading={loading}
      />
      <KpiCard
        title="Radioactive Waste"
        metric={kpis?.mgRadioactive ?? null}
        unit="mg"
        loading={loading}
      />
    </section>
  );
}
