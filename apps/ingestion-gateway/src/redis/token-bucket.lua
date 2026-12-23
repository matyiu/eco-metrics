-- Atomic token bucket rate limiter executed inside Redis.
--
-- KEYS[1]: rl:{deviceId}
-- ARGV[1]: capacity (max tokens / burst)
-- ARGV[2]: refillPerMs (capacity / (windowSeconds * 1000))
-- ARGV[3]: nowMs
-- ARGV[4]: ttlSeconds (key expiration when idle)
--
-- Returns: { allowed (1|0), remainingTokensInt, retryAfterSeconds }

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
