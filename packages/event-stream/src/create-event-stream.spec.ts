import { describe, expect, it } from 'vitest';
import { createEventStream } from './create-event-stream.js';
import { RedisStreamsEventStream } from './redis/RedisStreamsEventStream.js';

describe('createEventStream', () => {
  it('selects RedisStreamsEventStream when driver is redis-streams', async () => {
    const stream = createEventStream({
      driver: 'redis-streams',
      redisUrl: 'redis://localhost:6379',
      streamKey: 'eco:telemetry:test',
    });
    expect(stream).toBeInstanceOf(RedisStreamsEventStream);
    await stream.close();
  });

  it('throws on unimplemented azure-event-hubs driver', () => {
    expect(() => createEventStream({ driver: 'azure-event-hubs' })).toThrow(
      /not implemented in Phase 1/,
    );
  });

  it('throws on unsupported driver name', () => {
    expect(() => createEventStream({ driver: 'unknown-driver' })).toThrow(
      /Unsupported EVENT_STREAM_DRIVER/,
    );
  });
});
