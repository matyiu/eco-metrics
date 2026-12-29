import { DataConsolidator } from './DataConsolidator.js';
import { DataConsolidatorMetrics } from './DataConsolidatorMetrics.js';
import { FactorHydrator } from './FactorHydrator.js';
import { FactorHydratorMetrics } from './FactorHydratorMetrics.js';
import { createCarbonIntensityProvider } from './carbon/create-carbon-intensity-provider.js';
import { loadConfig } from './config.js';
import { MongoPrimaryDb } from './mongo/MongoPrimaryDb.js';
import { RedisHotStoreFlush } from './redis/RedisHotStoreFlush.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const once = process.argv.includes('--once');
  const hydrateOnly = process.argv.includes('--hydrate-only');
  const consolidatorMetrics = new DataConsolidatorMetrics();
  const hydratorMetrics = new FactorHydratorMetrics();

  const hotStoreFlush = new RedisHotStoreFlush({
    url: config.redisHotStoreUrl,
    scanCount: config.consolidatorScanCount,
  });
  const primaryDb = new MongoPrimaryDb({
    url: config.primaryDbUrl,
    dbName: config.primaryDbName,
  });

  const carbonProvider = createCarbonIntensityProvider({
    driver: config.carbonProvider,
    electricityMapsApiKey: config.electricityMapsApiKey,
    electricityMapsBaseUrl: config.electricityMapsBaseUrl,
    carbonCsvPath: config.carbonCsvPath,
    carbonCsvUrl: config.carbonCsvUrl,
    timeoutMs: config.factorHydrationTimeoutMs,
  });

  const factorHydrator = new FactorHydrator(carbonProvider, primaryDb, {
    metrics: hydratorMetrics,
  });
  const consolidator = new DataConsolidator(hotStoreFlush, primaryDb, {
    keyPattern: config.consolidatorKeyPattern,
    metrics: consolidatorMetrics,
  });

  await primaryDb.ensureIndexes();

  let consolidatorTimer: NodeJS.Timeout | undefined;
  let hydratorTimer: NodeJS.Timeout | undefined;
  let consolidating = false;
  let hydrating = false;
  let shuttingDown = false;

  const runHydration = async (): Promise<void> => {
    if (hydrating || shuttingDown) return;
    hydrating = true;
    try {
      const result = await factorHydrator.hydrate();
      console.info('FactorHydrator run completed', result);
    } catch (error) {
      console.error('FactorHydrator run failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      hydrating = false;
    }
  };

  const runConsolidation = async (): Promise<void> => {
    if (consolidating || shuttingDown) return;
    consolidating = true;
    try {
      const result = await consolidator.consolidate();
      console.info('DataConsolidator run completed', result);
    } catch (error) {
      console.error('DataConsolidator run failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      consolidating = false;
    }
  };

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`Shutting down eco-jobs (${signal})`);
    if (consolidatorTimer) clearInterval(consolidatorTimer);
    if (hydratorTimer) clearInterval(hydratorTimer);
    await Promise.allSettled([hotStoreFlush.close(), primaryDb.close()]);
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await runHydration();

  if (!hydrateOnly) {
    await runConsolidation();
  }

  if (once) {
    await shutdown('once');
    return;
  }

  hydratorTimer = setInterval(() => {
    void runHydration();
  }, config.factorHydrationIntervalSeconds * 1000);

  if (!hydrateOnly) {
    consolidatorTimer = setInterval(() => {
      void runConsolidation();
    }, config.consolidatorIntervalSeconds * 1000);
  }
}

void main().catch((error) => {
  console.error('Fatal eco-jobs error', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
