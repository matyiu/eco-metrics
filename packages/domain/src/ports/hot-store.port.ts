export interface EnergyDelta {
  cpuKwh: number;
  displayKwh: number;
  afkKwh: number;
}

export interface DeviceMonthlyDelta {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly deviceId: string;
  readonly deviceName: string;
  readonly lastUser: string;
  readonly displaysJson: string;
  readonly activeSec: number;
  readonly afkSec: number;
  readonly byCountry: Readonly<Record<string, EnergyDelta>>;
}

export interface DailyDelta {
  readonly clientId: string;
  readonly date: string; // YYYY-MM-DD
  readonly byCountry: Readonly<Record<string, EnergyDelta>>;
  readonly colorPages: number;
  readonly bwPages: number;
}

export interface PrinterMonthlyDelta {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly printerNorm: string;
  readonly printerName: string;
  readonly lastUser: string;
  readonly colorPages: number;
  readonly bwPages: number;
}

export interface UserPrintMonthlyDelta {
  readonly clientId: string;
  readonly month: string; // YYYY-MM
  readonly deviceUser: string;
  readonly colorPages: number;
  readonly bwPages: number;
}

export interface HotStoreBatchUpdate {
  readonly dedupeKeys: readonly string[];
  readonly dedupeTtlSeconds: number;
  readonly devices: readonly DeviceMonthlyDelta[];
  readonly daily: readonly DailyDelta[];
  readonly printers: readonly PrinterMonthlyDelta[];
  readonly userPrints: readonly UserPrintMonthlyDelta[];
}

/**
 * DIP port (ADR-04) for `redis-hot-store` (ADR-01, ADR-02).
 *
 * Implementations must execute `getExistingDedupeKeys` as a single batched
 * read (`MGET`) and `applyBatch` as a single atomic write (`MULTI/EXEC` or Lua)
 * so retries after a worker crash never double-count deltas.
 */
export interface HotStorePort {
  /** Returns the subset of `dedupe:{deviceId}:{win5m}` keys that already exist. */
  getExistingDedupeKeys(keys: readonly string[]): Promise<ReadonlySet<string>>;

  /** Atomically applies all `eco:*` Hash deltas/metadata and sets dedupe keys with TTL. */
  applyBatch(batch: HotStoreBatchUpdate): Promise<void>;

  /** Releases underlying store connections/resources. */
  close(): Promise<void>;
}
