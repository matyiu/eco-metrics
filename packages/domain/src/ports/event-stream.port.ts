import type { TelemetryEvent } from '../telemetry-event.js';

export interface EventStreamMessage<TPayload = TelemetryEvent> {
  /** Driver-assigned stream message ID or offset (e.g. Redis Stream ID). */
  readonly id: string;
  readonly payload: TPayload;
}

export interface EventStreamReadOptions {
  readonly group: string;
  readonly consumer: string;
  readonly count: number;
  readonly blockMs?: number;
}

/**
 * Strategy port (ADR-04) decoupling ingestion and stream processing from
 * the underlying broker (Redis Streams / memory in local, Event Hubs / Kafka in prod).
 *
 * Adapters must preserve per-device ordering / partitioning using `event.device.id`
 * so concurrent consumer replicas do not race on deduplication (ADR-01).
 */
export interface EventStreamPort {
  /** Publishes a validated TelemetryEvent and returns the assigned message ID. */
  publish(event: TelemetryEvent): Promise<string>;

  /** Reads up to `options.count` pending/new messages for a consumer group. */
  readGroup(options: EventStreamReadOptions): Promise<EventStreamMessage<TelemetryEvent>[]>;

  /** Acknowledges processed message IDs for the given consumer group. Returns count acked. */
  acknowledge(group: string, messageIds: readonly string[]): Promise<number>;

  /** Releases underlying broker connections/resources. */
  close(): Promise<void>;
}
