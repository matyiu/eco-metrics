import { DEFAULT_DEDUPE_WINDOW_SECONDS } from '@eco-metrics/domain';

export interface IngestionGatewayConfig {
  readonly port: number;
  readonly host: string;
  readonly redisUrl: string;
  readonly rateLimitMax: number;
  readonly rateLimitWindowSeconds: number;
  readonly dedupeWindowSeconds: number;
  readonly dedupeTtlSeconds: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): IngestionGatewayConfig {
  return {
    port: readPositiveInt(env, 'INGESTION_GATEWAY_PORT', 3001),
    host: env['INGESTION_GATEWAY_HOST'] ?? '0.0.0.0',
    redisUrl: env['REDIS_INGESTION_CACHE_URL'] ?? 'redis://localhost:6380',
    rateLimitMax: readPositiveInt(env, 'INGESTION_RATE_LIMIT_MAX', 60),
    rateLimitWindowSeconds: readPositiveInt(env, 'INGESTION_RATE_LIMIT_WINDOW_SECONDS', 60),
    dedupeWindowSeconds: readPositiveInt(
      env,
      'DEDUPE_WINDOW_SECONDS',
      DEFAULT_DEDUPE_WINDOW_SECONDS,
    ),
    dedupeTtlSeconds: readPositiveInt(env, 'INGESTION_DEDUPE_TTL_SECONDS', 7200),
  };
}

function readPositiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
