import type { IngestionCachePort, RateLimitResult } from '@eco-metrics/domain';
import { Redis } from 'ioredis';

export interface RedisIngestionCacheOptions {
  readonly url: string;
  /** Maximum token bucket capacity (burst allowance). */
  readonly rateLimitMax: number;
  /** Window over which a full bucket of tokens refills, in seconds. */
  readonly rateLimitWindowSeconds: number;
}

/**
 * Atomic Lua token bucket script executed inside Redis.
 *
 * KEYS[1]: rl:{deviceId}
 * ARGV[1]: capacity (max tokens / burst)
 * ARGV[2]: refillPerMs (capacity / (windowSeconds * 1000))
 * ARGV[3]: nowMs
 * ARGV[4]: ttlSeconds (key expiration when idle)
 *
 * Returns: [allowed (1|0), remainingTokensInt, retryAfterSeconds]
 */
const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refillPerMs = tonumber(ARGV[2])
local nowMs = tonumber(ARGV[3])
local ttlSeconds = tonumber(ARGV[4])

local data = redis.call('HMGET', key, 'tokens', 'lastRefillMs')
local tokens = tonumber(data[1])
local lastRefillMs = tonumber(data[2])

if tokens == nil or lastRefillMs == nil then
  tokens = capacity
  lastRefillMs = nowMs
else
  local elapsed = math.max(0, nowMs - lastRefillMs)
  tokens = math.min(capacity, tokens + (elapsed * refillPerMs))
  lastRefillMs = nowMs
end

local allowed = 0
local retryAfterSeconds = 0

if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
else
  local missing = 1 - tokens
  retryAfterSeconds = math.ceil((missing / refillPerMs) / 1000)
end

redis.call('HSET', key, 'tokens', tostring(tokens), 'lastRefillMs', tostring(lastRefillMs))
redis.call('EXPIRE', key, ttlSeconds)

return { allowed, math.floor(tokens), retryAfterSeconds }
`;

/**
 * Edge cache adapter backed by `redis-ingestion-cache` (ADR-01, ADR-04).
 */
export class RedisIngestionCache implements IngestionCachePort {
  private readonly redis: Redis;
  private readonly rateLimitMax: number;
  private readonly rateLimitWindowSeconds: number;
  private readonly refillPerMs: number;

  constructor(options: RedisIngestionCacheOptions) {
    this.redis = new Redis(options.url);
    this.rateLimitMax = options.rateLimitMax;
    this.rateLimitWindowSeconds = options.rateLimitWindowSeconds;
    this.refillPerMs = options.rateLimitMax / (options.rateLimitWindowSeconds * 1000);
  }

  async consumeRateLimit(deviceId: string): Promise<RateLimitResult> {
    const key = `rl:${deviceId}`;
    const result = (await this.redis.eval(
      TOKEN_BUCKET_LUA,
      1,
      key,
      this.rateLimitMax,
      this.refillPerMs,
      Date.now(),
      this.rateLimitWindowSeconds,
    )) as [number, number, number];

    const [allowedFlag, remaining, retryAfterSeconds] = result;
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
