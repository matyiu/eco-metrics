export interface FactorHydratorMetricsSnapshot {
  readonly runs: number;
  readonly hydrated: number;
  readonly fallbackUsed: number;
  readonly skippedFinal: number;
  readonly finalized: number;
  readonly failed: number;
}

export class FactorHydratorMetrics {
  private runs = 0;
  private hydrated = 0;
  private fallbackUsed = 0;
  private skippedFinal = 0;
  private finalized = 0;
  private failed = 0;

  incrementRuns(): void {
    this.runs += 1;
  }

  addHydrated(count: number): void {
    this.hydrated += count;
  }

  incrementFallbackUsed(count = 1): void {
    this.fallbackUsed += count;
  }

  addSkippedFinal(count: number): void {
    this.skippedFinal += count;
  }

  addFinalized(count: number): void {
    this.finalized += count;
  }

  incrementFailed(): void {
    this.failed += 1;
  }

  snapshot(): FactorHydratorMetricsSnapshot {
    return {
      runs: this.runs,
      hydrated: this.hydrated,
      fallbackUsed: this.fallbackUsed,
      skippedFinal: this.skippedFinal,
      finalized: this.finalized,
      failed: this.failed,
    };
  }
}
