import { readFileSync } from 'node:fs';
import type { IngestionCachePort, RateLimitResult } from '@eco-metrics/domain';
import { Redis } from 'ioredis';

export interface RedisIngestionCacheOptions {
  readonly url: string;
  /** Maximum token bucket capacity (burst allowance). */
  readonly rateLimitMax: number;
  /** Window over which a full bucket of tokens refills, in seconds. */
  readonly rateLimitWindowSeconds: number;
}

const TOKEN_BUCKET_LUA = readFileSync(new URL('./token-bucket.lua', import.meta.url), 'utf8');

type TokenBucketRedis = Redis & {
  consumeTokenBucket(
    key: string,
    capacity: number,
    refillPerMs: number,
    nowMs: number,
    ttlSeconds: number,
  ): Promise<[number, number, number]>;
};

/**
 * Edge cache adapter backed by `redis-ingestion-cache` (ADR-01, ADR-04).
 */
export class RedisIngestionCache implements IngestionCachePort {
  private readonly redis: TokenBucketRedis;
  private readonly rateLimitMax: number;
  private readonly rateLimitWindowSeconds: number;
  private readonly refillPerMs: number;

  constructor(options: RedisIngestionCacheOptions) {
    const client = new Redis(options.url);
    // Registered via defineCommand so ioredis caches the script SHA (EVALSHA).
    client.defineCommand('consumeTokenBucket', {
      numberOfKeys: 1,
      lua: TOKEN_BUCKET_LUA,
    });

    this.redis = client as TokenBucketRedis;
    this.rateLimitMax = options.rateLimitMax;
    this.rateLimitWindowSeconds = options.rateLimitWindowSeconds;
    this.refillPerMs = options.rateLimitMax / (options.rateLimitWindowSeconds * 1000);
  }

  async consumeRateLimit(deviceId: string): Promise<RateLimitResult> {
    const [allowedFlag, remaining, retryAfterSeconds] = await this.redis.consumeTokenBucket(
      `rl:${deviceId}`,
      this.rateLimitMax,
      this.refillPerMs,
      Date.now(),
      this.rateLimitWindowSeconds,
    );

    const allowed = allowedFlag === 1;
    if (!allowed && retryAfterSeconds > 0) {
      return { allowed: false, remaining, retryAfterSeconds };
    }
    return { allowed, remaining };
  }

  async isDuplicate(deviceId: string, windowKey: string): Promise<boolean> {
    const value = await this.redis.get(`dedupe:${deviceId}:${windowKey}`);
    return value !== null;
  }

  async markProcessed(deviceId: string, windowKey: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(`dedupe:${deviceId}:${windowKey}`, '1', 'EX', ttlSeconds);
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
