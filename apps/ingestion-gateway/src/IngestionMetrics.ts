export interface IngestionMetricsSnapshot {
  readonly accepted_events: number;
  readonly dropped_invalid_events: number;
  readonly duplicate_events: number;
  readonly rate_limited_events: number;
}

/**
 * Lightweight in-memory counter store for IngestionGateway observability.
 */
export class IngestionMetrics {
  private accepted = 0;
  private droppedInvalid = 0;
  private duplicate = 0;
  private rateLimited = 0;

  incrementAccepted(): void {
    this.accepted += 1;
  }

  incrementDroppedInvalid(): void {
    this.droppedInvalid += 1;
  }

  incrementDuplicate(): void {
    this.duplicate += 1;
  }

  incrementRateLimited(): void {
    this.rateLimited += 1;
  }

  snapshot(): IngestionMetricsSnapshot {
    return {
      accepted_events: this.accepted,
      dropped_invalid_events: this.droppedInvalid,
      duplicate_events: this.duplicate,
      rate_limited_events: this.rateLimited,
    };
  }
}
