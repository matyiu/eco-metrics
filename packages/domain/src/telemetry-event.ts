import { z } from 'zod';

/**
 * Schema for CPU power telemetry over the reporting interval (in watts).
 * Only `avg` is used for energy estimation; `min` and `max` are informational.
 */
export const CpuPowerWattsSchema = z.object({
  min: z.number().nonnegative(),
  avg: z.number().nonnegative(),
  max: z.number().nonnegative(),
});

export const CpuTelemetrySchema = z.object({
  model: z.string().min(1).nullable().optional(),
  powerWatts: CpuPowerWattsSchema.nullable().optional(),
});

export const DisplayTelemetrySchema = z.object({
  model: z.string().min(1).nullable().optional(),
  inches: z.number().positive(),
  powerWatts: z.number().nonnegative().nullable().optional(),
});

export const HardwareTelemetrySchema = z.object({
  cpu: CpuTelemetrySchema.nullable().optional(),
  displays: z.array(DisplayTelemetrySchema).nullable().optional(),
});

export const LocationSignalsSchema = z.object({
  publicIp: z.string().min(1).nullable().optional(),
  timezone: z.string().min(1).nullable().optional(),
  locale: z.string().min(1).nullable().optional(),
});

export const ActivityTelemetrySchema = z.object({
  intervalSeconds: z.number().int().positive(),
  activeSeconds: z.number().int().nonnegative(),
  afkSeconds: z.number().int().nonnegative(),
});

export const PrintingEntrySchema = z.object({
  printerName: z.string().min(1),
  colorPages: z.number().int().nonnegative(),
  bwPages: z.number().int().nonnegative(),
});

export const DeviceIdentitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  user: z.string().min(1),
});

/**
 * Canonical TelemetryEvent ingestion contract (Contratos - Fase 1).
 *
 * Minimum required fields:
 * - `eventTime` (ISO 8601 UTC timestamp for 5-min event-time deduplication window)
 * - `clientId`
 * - `device.id`, `device.name`, `device.user`
 */
export const TelemetryEventSchema = z.object({
  schemaVersion: z.literal('1.0').optional().default('1.0'),
  eventTime: z.iso.datetime({ offset: false }).transform((value) => new Date(value)),
  clientId: z.string().min(1),
  device: DeviceIdentitySchema,
  locationSignals: LocationSignalsSchema.optional(),
  activity: ActivityTelemetrySchema.optional(),
  hardware: HardwareTelemetrySchema.optional(),
  printing: z.array(PrintingEntrySchema).optional().default([]),
});

export type CpuPowerWatts = z.infer<typeof CpuPowerWattsSchema>;
export type CpuTelemetry = z.infer<typeof CpuTelemetrySchema>;
export type DisplayTelemetry = z.infer<typeof DisplayTelemetrySchema>;
export type HardwareTelemetry = z.infer<typeof HardwareTelemetrySchema>;
export type LocationSignals = z.infer<typeof LocationSignalsSchema>;
export type ActivityTelemetry = z.infer<typeof ActivityTelemetrySchema>;
export type PrintingEntry = z.infer<typeof PrintingEntrySchema>;
export type DeviceIdentity = z.infer<typeof DeviceIdentitySchema>;
export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;
export type TelemetryEventInput = z.input<typeof TelemetryEventSchema>;

export type TelemetryEventParseResult =
  | { ok: true; data: TelemetryEvent }
  | { ok: false; error: z.ZodError<TelemetryEvent> };

/**
 * Non-throwing validation helper for IngestionGateway and stream consumers.
 * Invalid events are dropped with warning/metric instead of returning HTTP 400.
 */
export function parseTelemetryEvent(input: unknown): TelemetryEventParseResult {
  const result = TelemetryEventSchema.safeParse(input);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  return { ok: false, error: result.error };
}
