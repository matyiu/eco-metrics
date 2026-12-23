export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds?: number;
}

/**
 * Strategy/DIP port (ADR-04) for edge rate limiting and deduplication
 * in IngestionGateway (ADR-01).
 */
export interface IngestionCachePort {
  /** Atomically consumes 1 token from `rl:{deviceId}` token bucket. */
  consumeRateLimit(deviceId: string): Promise<RateLimitResult>;

  /** Checks whether `dedupe:{deviceId}:{win5m}` already exists. */
  isDuplicate(deviceId: string, windowKey: string): Promise<boolean>;

  /** Marks `dedupe:{deviceId}:{win5m}` = "1" with TTL (called after EventStream.publish). */
  markProcessed(deviceId: string, windowKey: string, ttlSeconds: number): Promise<void>;

  /** Releases underlying cache connections/resources. */
  close(): Promise<void>;
}
