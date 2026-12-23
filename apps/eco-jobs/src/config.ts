export interface EcoJobsConfig {
  readonly redisHotStoreUrl: string;
  readonly primaryDbUrl: string;
  readonly primaryDbName: string;
  readonly consolidatorIntervalSeconds: number;
  readonly consolidatorKeyPattern: string;
  readonly consolidatorScanCount: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): EcoJobsConfig {
  return {
    redisHotStoreUrl: env['REDIS_HOT_STORE_URL'] ?? 'redis://localhost:6379',
    primaryDbUrl: env['PRIMARY_DB_URL'] ?? 'mongodb://localhost:27017/eco_metrics',
    primaryDbName: env['PRIMARY_DB_NAME'] ?? 'eco_metrics',
    consolidatorIntervalSeconds: readPositiveInt(env, 'CONSOLIDATOR_INTERVAL_SECONDS', 900),
    consolidatorKeyPattern: env['CONSOLIDATOR_KEY_PATTERN'] ?? 'eco:*',
    consolidatorScanCount: readPositiveInt(env, 'CONSOLIDATOR_SCAN_COUNT', 200),
  };
}

function readPositiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
