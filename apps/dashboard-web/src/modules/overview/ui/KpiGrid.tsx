'use client';

import {
  AlertTriangleIcon,
  GlobeIcon,
  PrinterIcon,
  ZapIcon,
} from '@/components/shared/Icons';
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
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <KpiCard
        title="Total Carbon Footprint"
        metric={kpis?.totalKgCo2e ?? null}
        unit="kgCO2e"
        loading={loading}
        icon={<GlobeIcon className="h-4.5 w-4.5" />}
        accent="primary"
      />
      <KpiCard
        title="Energy Footprint"
        metric={kpis?.energyKgCo2e ?? null}
        unit="kgCO2e"
        loading={loading}
        icon={<ZapIcon className="h-4.5 w-4.5" />}
        accent="primary"
        href="/energy"
        linkLabel="Inspect top devices"
      />
      <KpiCard
        title="Printing Footprint"
        metric={kpis?.printingKgCo2e ?? null}
        unit="kgCO2e"
        loading={loading}
        icon={<PrinterIcon className="h-4.5 w-4.5" />}
        accent="secondary"
        href="/printing"
        linkLabel="Inspect printing"
      />
      <KpiCard
        title="Radioactive Waste"
        metric={kpis?.mgRadioactive ?? null}
        unit="mg"
        loading={loading}
        icon={<AlertTriangleIcon className="h-4.5 w-4.5" />}
        accent="amber"
        href="/energy"
        linkLabel="View nuclear mix impact"
      />
    </section>
  );
}
