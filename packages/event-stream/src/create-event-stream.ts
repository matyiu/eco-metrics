import type { EventStreamPort } from '@eco-metrics/domain';
import { RedisStreamsEventStream } from './redis/RedisStreamsEventStream.js';

export type EventStreamDriver = 'redis-streams' | 'azure-event-hubs';

export interface EventStreamConfig {
  readonly driver?: string | undefined;
  readonly redisUrl?: string | undefined;
  readonly streamKey?: string | undefined;
}

const DEFAULT_DRIVER: EventStreamDriver = 'redis-streams';
const DEFAULT_REDIS_URL = 'redis://localhost:6379';
const DEFAULT_STREAM_KEY = 'eco:telemetry:events';

/**
 * Composition-root factory selecting the EventStreamPort strategy from
 * configuration / environment variables (`EVENT_STREAM_DRIVER`, ADR-04).
 */
export function createEventStream(config: EventStreamConfig = {}): EventStreamPort {
  const driver = config.driver ?? process.env['EVENT_STREAM_DRIVER'] ?? DEFAULT_DRIVER;

  switch (driver) {
    case 'redis-streams':
      return new RedisStreamsEventStream({
        url: config.redisUrl ?? process.env['REDIS_HOT_STORE_URL'] ?? DEFAULT_REDIS_URL,
        streamKey: config.streamKey ?? process.env['EVENT_STREAM_KEY'] ?? DEFAULT_STREAM_KEY,
      });
    case 'azure-event-hubs':
      throw new Error('EVENT_STREAM_DRIVER="azure-event-hubs" is not implemented in Phase 1');
    default:
      throw new Error(
        `Unsupported EVENT_STREAM_DRIVER="${driver}". Expected one of: redis-streams, azure-event-hubs`,
      );
  }
}
