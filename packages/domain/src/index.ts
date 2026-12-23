export const DOMAIN_MODULE = 'eco-metrics';

export {
  ActivityTelemetrySchema,
  CpuPowerWattsSchema,
  CpuTelemetrySchema,
  DeviceIdentitySchema,
  DisplayTelemetrySchema,
  HardwareTelemetrySchema,
  LocationSignalsSchema,
  PrintingEntrySchema,
  TelemetryEventSchema,
  parseTelemetryEvent,
  type ActivityTelemetry,
  type CpuPowerWatts,
  type CpuTelemetry,
  type DeviceIdentity,
  type DisplayTelemetry,
  type HardwareTelemetry,
  type LocationSignals,
  type PrintingEntry,
  type TelemetryEvent,
  type TelemetryEventInput,
  type TelemetryEventParseResult,
} from './telemetry-event.js';

export type {
  EventStreamMessage,
  EventStreamPort,
  EventStreamReadOptions,
} from './ports/event-stream.port.js';

export type {
  IngestionCachePort,
  RateLimitResult,
} from './ports/ingestion-cache.port.js';
