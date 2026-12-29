import { DEFAULT_DEDUPE_WINDOW_SECONDS, DEFAULT_TENANT_COUNTRY_CODE } from '@eco-metrics/domain';

export interface TelemetryProcessorConfig {
  readonly redisHotStoreUrl: string;
  readonly eventStreamDriver: string;
  readonly eventStreamKey: string;
  readonly eventStreamGroup: string;
  readonly eventStreamConsumer: string;
  readonly geoIpProvider: string;
  readonly geoIpDbPath: string | undefined;
  readonly batchSize: number;
  readonly blockMs: number;
  readonly dedupeWindowSeconds: number;
  readonly dedupeTtlSeconds: number;
  readonly defaultCountryCode: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): TelemetryProcessorConfig {
  return {
    redisHotStoreUrl: env['REDIS_HOT_STORE_URL'] ?? 'redis://localhost:6379',
    eventStreamDriver: env['EVENT_STREAM_DRIVER'] ?? 'redis-streams',
    eventStreamKey: env['EVENT_STREAM_KEY'] ?? 'eco:telemetry:events',
    eventStreamGroup: env['EVENT_STREAM_GROUP'] ?? 'telemetry-processors',
    eventStreamConsumer: env['EVENT_STREAM_CONSUMER'] ?? 'processor-1',
    geoIpProvider: env['GEOIP_PROVIDER'] ?? 'mock',
    geoIpDbPath: env['GEOIP_DB_PATH']?.trim() || undefined,
    batchSize: readPositiveInt(env, 'TELEMETRY_BATCH_SIZE', 100),
    blockMs: readPositiveInt(env, 'TELEMETRY_BLOCK_MS', 2000),
    dedupeWindowSeconds: readPositiveInt(
      env,
      'DEDUPE_WINDOW_SECONDS',
      DEFAULT_DEDUPE_WINDOW_SECONDS,
    ),
    dedupeTtlSeconds: readPositiveInt(env, 'TELEMETRY_DEDUPE_TTL_SECONDS', 7200),
    defaultCountryCode: (env['DEFAULT_TENANT_COUNTRY_CODE'] ?? DEFAULT_TENANT_COUNTRY_CODE)
      .trim()
      .toUpperCase(),
  };
}

function readPositiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
