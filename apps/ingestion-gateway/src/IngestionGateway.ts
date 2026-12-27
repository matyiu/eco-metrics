import {
  DEFAULT_DEDUPE_WINDOW_SECONDS,
  formatDedupeWindow,
  parseTelemetryEvent,
  type EventStreamPort,
  type IngestionCachePort,
} from '@eco-metrics/domain';
import { IngestionMetrics } from './IngestionMetrics.js';

export interface IngestionLogger {
  warn(message: string): void;
}

export interface IngestionGatewayOptions {
  readonly cache: IngestionCachePort;
  readonly eventStream: EventStreamPort;
  readonly metrics: IngestionMetrics;
  readonly dedupeTtlSeconds: number;
  readonly dedupeWindowSeconds?: number | undefined;
  readonly logger?: IngestionLogger | undefined;
}

export type IngestionResult =
  | { readonly outcome: 'accepted'; readonly messageId: string; readonly windowKey: string }
  | { readonly outcome: 'duplicate'; readonly windowKey: string }
  | { readonly outcome: 'dropped_invalid'; readonly reason: string }
  | { readonly outcome: 'rate_limited'; readonly retryAfterSeconds?: number };

/**
 * Edge ingestion application service (ADR-01, Contratos - Fase 1).
 *
 * Order of operations:
 * 1. Validate minimum required fields (silent drop without HTTP 400 on failure).
 * 2. Consume 1 token from per-device token bucket (`rl:{deviceId}`).
 * 3. Check 5-minute event-time dedupe key (`dedupe:{deviceId}:{win5m}`).
 * 4. Publish to EventStream, then mark processed in IngestionCache.
 */
export class IngestionGateway {
  private readonly cache: IngestionCachePort;
  private readonly eventStream: EventStreamPort;
  private readonly metrics: IngestionMetrics;
  private readonly dedupeTtlSeconds: number;
  private readonly dedupeWindowSeconds: number;
  private readonly logger: IngestionLogger;

  constructor(options: IngestionGatewayOptions) {
    this.cache = options.cache;
    this.eventStream = options.eventStream;
    this.metrics = options.metrics;
    this.dedupeTtlSeconds = options.dedupeTtlSeconds;
    this.dedupeWindowSeconds = options.dedupeWindowSeconds ?? DEFAULT_DEDUPE_WINDOW_SECONDS;
    this.logger = options.logger ?? console;
  }

  async ingest(rawPayload: unknown): Promise<IngestionResult> {
    const parsed = parseTelemetryEvent(rawPayload);
    if (!parsed.ok) {
      const reason = parsed.error.issues
        .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
        .join('; ');
      this.metrics.incrementDroppedInvalid();
      this.logger.warn(`[ingestion-gateway] dropped_invalid_events reason="${reason}"`);
      return { outcome: 'dropped_invalid', reason };
    }

    const event = parsed.data;
    const rateLimit = await this.cache.consumeRateLimit(event.device.id);
    if (!rateLimit.allowed) {
      this.metrics.incrementRateLimited();
      return rateLimit.retryAfterSeconds !== undefined
        ? { outcome: 'rate_limited', retryAfterSeconds: rateLimit.retryAfterSeconds }
        : { outcome: 'rate_limited' };
    }

    const windowKey = formatDedupeWindow(event.eventTime, this.dedupeWindowSeconds);
    const duplicate = await this.cache.isDuplicate(event.device.id, windowKey);
    if (duplicate) {
      this.metrics.incrementDuplicate();
      return { outcome: 'duplicate', windowKey };
    }

    const messageId = await this.eventStream.publish(event);
    await this.cache.markProcessed(event.device.id, windowKey, this.dedupeTtlSeconds);
    this.metrics.incrementAccepted();

    return { outcome: 'accepted', messageId, windowKey };
  }
}
