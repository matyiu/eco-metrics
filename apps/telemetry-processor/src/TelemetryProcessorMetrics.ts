export interface TelemetryProcessorMetricsSnapshot {
  readonly batchesProcessed: number;
  readonly eventsReceived: number;
  readonly eventsProcessed: number;
  readonly eventsDeduplicated: number;
  readonly vpnMismatchesDetected: number;
  readonly errors: number;
}

/**
 * Lightweight in-memory counters for `TelemetryProcessor` observability.
 */
export class TelemetryProcessorMetrics {
  private batchesProcessed = 0;
  private eventsReceived = 0;
  private eventsProcessed = 0;
  private eventsDeduplicated = 0;
  private vpnMismatchesDetected = 0;
  private errors = 0;

  incrementBatchesProcessed(): void {
    this.batchesProcessed += 1;
  }

  addEventsReceived(count: number): void {
    this.eventsReceived += count;
  }

  addEventsProcessed(count: number): void {
    this.eventsProcessed += count;
  }

  addEventsDeduplicated(count: number): void {
    this.eventsDeduplicated += count;
  }

  addVpnMismatches(count: number): void {
    this.vpnMismatchesDetected += count;
  }

  incrementErrors(): void {
    this.errors += 1;
  }

  snapshot(): TelemetryProcessorMetricsSnapshot {
    return {
      batchesProcessed: this.batchesProcessed,
      eventsReceived: this.eventsReceived,
      eventsProcessed: this.eventsProcessed,
      eventsDeduplicated: this.eventsDeduplicated,
      vpnMismatchesDetected: this.vpnMismatchesDetected,
      errors: this.errors,
    };
  }
}
