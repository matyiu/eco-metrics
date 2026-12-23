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

export type { GeoIpPort } from './ports/geo-ip.port.js';

export type {
  DailyDelta,
  DeviceMonthlyDelta,
  EnergyDelta,
  HotStoreBatchUpdate,
  HotStorePort,
  PrinterMonthlyDelta,
  UserPrintMonthlyDelta,
} from './ports/hot-store.port.js';

export { formatFiveMinuteWindow } from './window.js';

export {
  DEFAULT_CPU_AVG_WATTS,
  DEFAULT_INTERVAL_SECONDS,
  DEFAULT_TENANT_COUNTRY_CODE,
  calculateEnergyDelta,
  countryFromLocale,
  countryFromTimezone,
  estimateDisplayWatts,
  normalizePrinterName,
  resolveCountryFromSignals,
  type ComputedEnergyDelta,
  type CountryResolutionResult,
} from './telemetry-calculations.js';
