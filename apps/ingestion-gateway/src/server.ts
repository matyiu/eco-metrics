import Fastify, { type FastifyInstance } from 'fastify';
import type { IngestionGateway } from './IngestionGateway.js';
import type { IngestionMetrics } from './IngestionMetrics.js';

export interface BuildServerOptions {
  readonly gateway: IngestionGateway;
  readonly metrics: IngestionMetrics;
}

export function buildServer(options: BuildServerOptions): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get('/health', async () => {
    return {
      status: 'ok',
      metrics: options.metrics.snapshot(),
    };
  });

  app.post('/v1/telemetry/events', async (request, reply) => {
    const result = await options.gateway.ingest(request.body);

    if (result.outcome === 'rate_limited') {
      if (result.retryAfterSeconds !== undefined) {
        void reply.header('Retry-After', String(result.retryAfterSeconds));
      }
      return reply.code(429).send({ status: 'rate_limited' });
    }

    // Accepted, duplicate, and silently dropped invalid payloads all return 202
    // to prevent retry loops on misbehaving agents (Contratos - Fase 1).
    return reply.code(202).send({ status: result.outcome });
  });

  return app;
}
