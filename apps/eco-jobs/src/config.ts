export interface EcoJobsConfig {
  readonly redisHotStoreUrl: string;
  readonly primaryDbUrl: string;
  readonly primaryDbName: string;
  readonly consolidatorIntervalSeconds: number;
  readonly consolidatorKeyPattern: string;
  readonly consolidatorScanCount: number;
  readonly carbonProvider: string;
  readonly electricityMapsApiKey?: string | undefined;
  readonly electricityMapsBaseUrl: string;
  readonly carbonCsvPath?: string | undefined;
  readonly carbonCsvUrl?: string | undefined;
  readonly factorHydrationIntervalSeconds: number;
  readonly factorHydrationTimeoutMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): EcoJobsConfig {
  return {
    redisHotStoreUrl: env['REDIS_HOT_STORE_URL'] ?? 'redis://localhost:6379',
    primaryDbUrl: env['PRIMARY_DB_URL'] ?? 'mongodb://localhost:27017/eco_metrics',
    primaryDbName: env['PRIMARY_DB_NAME'] ?? 'eco_metrics',
    consolidatorIntervalSeconds: readPositiveInt(env, 'CONSOLIDATOR_INTERVAL_SECONDS', 900),
    consolidatorKeyPattern: env['CONSOLIDATOR_KEY_PATTERN'] ?? 'eco:*',
    consolidatorScanCount: readPositiveInt(env, 'CONSOLIDATOR_SCAN_COUNT', 200),
    carbonProvider: env['CARBON_PROVIDER'] ?? 'static',
    electricityMapsApiKey: env['ELECTRICITY_MAPS_API_KEY']?.trim() || undefined,
    electricityMapsBaseUrl: env['ELECTRICITY_MAPS_BASE_URL'] ?? 'https://api.electricitymap.org',
    carbonCsvPath: env['CARBON_CSV_PATH']?.trim() || undefined,
    carbonCsvUrl: env['CARBON_CSV_URL']?.trim() || undefined,
    factorHydrationIntervalSeconds: readPositiveInt(
      env,
      'FACTOR_HYDRATION_INTERVAL_SECONDS',
      86400,
    ),
    factorHydrationTimeoutMs: readPositiveInt(env, 'FACTOR_HYDRATION_TIMEOUT_MS', 5000),
  };
}

function readPositiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
