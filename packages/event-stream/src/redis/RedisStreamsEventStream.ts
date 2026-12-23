import {
  parseTelemetryEvent,
  type EventStreamMessage,
  type EventStreamPort,
  type EventStreamReadOptions,
  type TelemetryEvent,
} from '@eco-metrics/domain';
import { Redis } from 'ioredis';

export interface RedisStreamsEventStreamOptions {
  readonly url: string;
  readonly streamKey: string;
}

type RawStreamEntry = [id: string, fields: string[]];
type RawStreamResponse = [streamKey: string, entries: RawStreamEntry[]][];

/**
 * Local EventStreamPort strategy backed by Redis Streams (ADR-04).
 *
 * Stores `deviceId` as a top-level stream field alongside the serialized JSON
 * payload so entries remain easy to inspect in `redis-cli` / RedisInsight.
 */
export class RedisStreamsEventStream implements EventStreamPort {
  private readonly redis: Redis;
  private readonly streamKey: string;
  private readonly initializedGroups = new Set<string>();

  constructor(options: RedisStreamsEventStreamOptions) {
    this.redis = new Redis(options.url);
    this.streamKey = options.streamKey;
  }

  async publish(event: TelemetryEvent): Promise<string> {
    const id = await this.redis.xadd(
      this.streamKey,
      '*',
      'deviceId',
      event.device.id,
      'payload',
      JSON.stringify(event),
    );

    if (id === null) {
      throw new Error(`Redis XADD returned null for stream "${this.streamKey}"`);
    }

    return id;
  }

  async readGroup(options: EventStreamReadOptions): Promise<EventStreamMessage<TelemetryEvent>[]> {
    await this.ensureGroup(options.group);

    const response = (
      options.blockMs !== undefined
        ? await this.redis.xreadgroup(
            'GROUP',
            options.group,
            options.consumer,
            'COUNT',
            options.count,
            'BLOCK',
            options.blockMs,
            'STREAMS',
            this.streamKey,
            '>',
          )
        : await this.redis.xreadgroup(
            'GROUP',
            options.group,
            options.consumer,
            'COUNT',
            options.count,
            'STREAMS',
            this.streamKey,
            '>',
          )
    ) as RawStreamResponse | null;

    if (!response) {
      return [];
    }

    const messages: EventStreamMessage<TelemetryEvent>[] = [];
    for (const [, entries] of response) {
      for (const [id, fields] of entries) {
        const rawPayload = extractField(fields, 'payload');
        if (rawPayload === undefined) {
          throw new Error(`Stream message "${id}" in "${this.streamKey}" is missing "payload" field`);
        }

        const parsedJson: unknown = JSON.parse(rawPayload);
        const result = parseTelemetryEvent(parsedJson);
        if (!result.ok) {
          throw new Error(
            `Stream message "${id}" in "${this.streamKey}" failed TelemetryEvent validation: ${result.error.message}`,
          );
        }

        messages.push({ id, payload: result.data });
      }
    }

    return messages;
  }

  async acknowledge(group: string, messageIds: readonly string[]): Promise<number> {
    if (messageIds.length === 0) {
      return 0;
    }

    return this.redis.xack(this.streamKey, group, ...messageIds);
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }

  private async ensureGroup(group: string): Promise<void> {
    if (this.initializedGroups.has(group)) {
      return;
    }

    try {
      await this.redis.xgroup('CREATE', this.streamKey, group, '0', 'MKSTREAM');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('BUSYGROUP')) {
        throw error;
      }
    }

    this.initializedGroups.add(group);
  }
}

function extractField(fields: readonly string[], name: string): string | undefined {
  for (let i = 0; i < fields.length - 1; i += 2) {
    if (fields[i] === name) {
      return fields[i + 1];
    }
  }
  return undefined;
}
