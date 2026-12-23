import { buildStaticEmissionFactorSeed, formatUtcMonth } from '@eco-metrics/domain';
import { DataConsolidator } from './DataConsolidator.js';
import { DataConsolidatorMetrics } from './DataConsolidatorMetrics.js';
import { loadConfig } from './config.js';
import { MongoPrimaryDb } from './mongo/MongoPrimaryDb.js';
import { RedisHotStoreFlush } from './redis/RedisHotStoreFlush.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const once = process.argv.includes('--once');
  const metrics = new DataConsolidatorMetrics();

  const hotStoreFlush = new RedisHotStoreFlush({
    url: config.redisHotStoreUrl,
    scanCount: config.consolidatorScanCount,
  });
  const primaryDb = new MongoPrimaryDb({
    url: config.primaryDbUrl,
    dbName: config.primaryDbName,
  });

  const consolidator = new DataConsolidator(hotStoreFlush, primaryDb, {
    keyPattern: config.consolidatorKeyPattern,
    metrics,
  });

  await primaryDb.ensureIndexes();
  await primaryDb.seedEmissionFactors(buildStaticEmissionFactorSeed(formatUtcMonth(new Date())));

  let timer: NodeJS.Timeout | undefined;
  let running = false;
  let shuttingDown = false;

  const runOnce = async (): Promise<void> => {
    if (running || shuttingDown) return;
    running = true;
    try {
      const result = await consolidator.consolidate();
      console.info('DataConsolidator run completed', result);
    } catch (error) {
      console.error('DataConsolidator run failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      running = false;
    }
  };

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`Shutting down eco-jobs (${signal})`);
    if (timer) clearInterval(timer);
    await Promise.allSettled([hotStoreFlush.close(), primaryDb.close()]);
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await runOnce();

  if (once) {
    await shutdown('once');
    return;
  }

  timer = setInterval(() => {
    void runOnce();
  }, config.consolidatorIntervalSeconds * 1000);
}

void main().catch((error) => {
  console.error('Fatal eco-jobs error', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
