import { createEventStream } from '@eco-metrics/event-stream';
import { loadConfig } from './config.js';
import { IngestionGateway } from './IngestionGateway.js';
import { IngestionMetrics } from './IngestionMetrics.js';
import { RedisIngestionCache } from './redis/RedisIngestionCache.js';
import { buildServer } from './server.js';

const config = loadConfig();
const cache = new RedisIngestionCache({
  url: config.redisUrl,
  rateLimitMax: config.rateLimitMax,
  rateLimitWindowSeconds: config.rateLimitWindowSeconds,
});
const eventStream = createEventStream();
const metrics = new IngestionMetrics();
const gateway = new IngestionGateway({
  cache,
  eventStream,
  metrics,
  dedupeWindowSeconds: config.dedupeWindowSeconds,
  dedupeTtlSeconds: config.dedupeTtlSeconds,
});

const app = buildServer({ gateway, metrics });

let stopping = false;

async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await app.close();
  await cache.close();
  await eventStream.close();
}

process.on('SIGINT', () => {
  void shutdown().finally(() => process.exit(0));
});
process.on('SIGTERM', () => {
  void shutdown().finally(() => process.exit(0));
});

async function main(): Promise<void> {
  await app.listen({ port: config.port, host: config.host });
  console.log(
    `[ingestion-gateway] listening on http://${config.host}:${config.port} (rateLimit=${config.rateLimitMax}/${config.rateLimitWindowSeconds}s, dedupeWindowSeconds=${config.dedupeWindowSeconds})`,
  );
}

main().catch((error: unknown) => {
  console.error('[ingestion-gateway] fatal error:', error);
  void shutdown().finally(() => process.exit(1));
});
