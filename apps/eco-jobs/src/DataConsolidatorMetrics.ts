export interface DataConsolidatorMetricsSnapshot {
  readonly runs: number;
  readonly keysScanned: number;
  readonly keysFlushed: number;
  readonly keysRetried: number;
  readonly keysSkippedMissing: number;
  readonly keysSkippedUnknown: number;
  readonly keysFailed: number;
}

export class DataConsolidatorMetrics {
  private runs = 0;
  private keysScanned = 0;
  private keysFlushed = 0;
  private keysRetried = 0;
  private keysSkippedMissing = 0;
  private keysSkippedUnknown = 0;
  private keysFailed = 0;

  incrementRuns(): void {
    this.runs += 1;
  }

  addKeysScanned(count: number): void {
    this.keysScanned += count;
  }

  incrementKeysFlushed(): void {
    this.keysFlushed += 1;
  }

  incrementKeysRetried(): void {
    this.keysRetried += 1;
  }

  incrementKeysSkippedMissing(): void {
    this.keysSkippedMissing += 1;
  }

  incrementKeysSkippedUnknown(): void {
    this.keysSkippedUnknown += 1;
  }

  incrementKeysFailed(): void {
    this.keysFailed += 1;
  }

  snapshot(): DataConsolidatorMetricsSnapshot {
    return {
      runs: this.runs,
      keysScanned: this.keysScanned,
      keysFlushed: this.keysFlushed,
      keysRetried: this.keysRetried,
      keysSkippedMissing: this.keysSkippedMissing,
      keysSkippedUnknown: this.keysSkippedUnknown,
      keysFailed: this.keysFailed,
    };
  }
}
