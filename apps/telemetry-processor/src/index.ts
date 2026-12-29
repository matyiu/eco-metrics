import { createEventStream } from '@eco-metrics/event-stream';
import { loadConfig } from './config.js';
import { createGeoIpProvider } from './geoip/createGeoIpProvider.js';
import { RedisHotStore } from './redis/RedisHotStore.js';
import { TelemetryProcessor } from './TelemetryProcessor.js';
import { TelemetryProcessorMetrics } from './TelemetryProcessorMetrics.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const eventStream = createEventStream({
    driver: config.eventStreamDriver,
    redisUrl: config.redisHotStoreUrl,
    streamKey: config.eventStreamKey,
  });
  const hotStore = new RedisHotStore({ url: config.redisHotStoreUrl });
  const geoIp = createGeoIpProvider(config.geoIpProvider, { dbPath: config.geoIpDbPath });
  const metrics = new TelemetryProcessorMetrics();

  const processor = new TelemetryProcessor({
    eventStream,
    hotStore,
    geoIp,
    metrics,
    group: config.eventStreamGroup,
    consumer: config.eventStreamConsumer,
    batchSize: config.batchSize,
    blockMs: config.blockMs,
    dedupeWindowSeconds: config.dedupeWindowSeconds,
    dedupeTtlSeconds: config.dedupeTtlSeconds,
    defaultCountryCode: config.defaultCountryCode,
  });

  let stopping = false;
  const requestShutdown = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    console.log(`[telemetry-processor] received ${signal}, shutting down after current batch...`);
  };

  process.on('SIGINT', () => requestShutdown('SIGINT'));
  process.on('SIGTERM', () => requestShutdown('SIGTERM'));

  console.log(
    `[telemetry-processor] started (driver=${config.eventStreamDriver}, geoIpProvider=${config.geoIpProvider}, stream=${config.eventStreamKey}, group=${config.eventStreamGroup}, consumer=${config.eventStreamConsumer}, batchSize=${config.batchSize}, dedupeWindowSeconds=${config.dedupeWindowSeconds})`,
  );

  try {
    while (!stopping) {
      try {
        const result = await processor.process();
        if (result.received > 0) {
          console.log(
            `[telemetry-processor] batch processed=${result.processed} deduped=${result.deduplicated} acked=${result.acknowledged} vpnMismatches=${result.vpnMismatches}`,
          );
        }
      } catch (error) {
        metrics.incrementErrors();
        console.error('[telemetry-processor] batch failed, will retry:', error);
        await sleep(500);
      }
    }
  } finally {
    await Promise.allSettled([eventStream.close(), hotStore.close()]);
    console.log('[telemetry-processor] stopped', metrics.snapshot());
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((error) => {
  console.error('[telemetry-processor] fatal error:', error);
  process.exitCode = 1;
});
