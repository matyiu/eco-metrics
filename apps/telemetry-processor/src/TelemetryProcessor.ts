import {
  DEFAULT_DEDUPE_WINDOW_SECONDS,
  DEFAULT_TENANT_COUNTRY_CODE,
  calculateEnergyDelta,
  formatDedupeWindow,
  normalizePrinterName,
  resolveCountryFromSignals,
  type DailyDelta,
  type DeviceMonthlyDelta,
  type EnergyDelta,
  type EventStreamPort,
  type GeoIpPort,
  type HotStorePort,
  type PrinterMonthlyDelta,
  type UserPrintMonthlyDelta,
} from '@eco-metrics/domain';
import { TelemetryProcessorMetrics } from './TelemetryProcessorMetrics.js';

export interface TelemetryProcessorOptions {
  readonly eventStream: EventStreamPort;
  readonly hotStore: HotStorePort;
  readonly geoIp: GeoIpPort;
  readonly metrics: TelemetryProcessorMetrics;
  readonly group: string;
  readonly consumer: string;
  readonly batchSize: number;
  readonly blockMs?: number | undefined;
  readonly dedupeTtlSeconds: number;
  readonly dedupeWindowSeconds?: number | undefined;
  readonly defaultCountryCode?: string | undefined;
}

export interface ProcessBatchResult {
  readonly received: number;
  readonly processed: number;
  readonly deduplicated: number;
  readonly acknowledged: number;
  readonly vpnMismatches: number;
}

interface MutableDeviceDelta {
  clientId: string;
  month: string;
  deviceId: string;
  deviceName: string;
  lastUser: string;
  displaysJson: string;
  activeSec: number;
  afkSec: number;
  byCountry: Record<string, EnergyDelta>;
}

interface MutableDailyDelta {
  clientId: string;
  date: string;
  byCountry: Record<string, EnergyDelta>;
  colorPages: number;
  bwPages: number;
}

interface MutablePrinterDelta {
  clientId: string;
  month: string;
  printerNorm: string;
  printerName: string;
  lastUser: string;
  colorPages: number;
  bwPages: number;
}

interface MutableUserPrintDelta {
  clientId: string;
  month: string;
  deviceUser: string;
  colorPages: number;
  bwPages: number;
}

/**
 * Batch stream consumer application service (ADR-01, ADR-02, Contratos - Fase 1).
 *
 * Order of operations per batch:
 * 1. Read up to `batchSize` messages from `EventStreamPort`.
 * 2. Execute ONE batched `MGET` on `HotStorePort` for `dedupe:{deviceId}:{win5m}`.
 * 3. Filter existing and in-batch duplicates, resolve country (anti-VPN), compute
 *    energy deltas (with CPU/display fallbacks), and pre-aggregate `eco:*` deltas in RAM.
 * 4. Persist all `eco:*` Hashes and dedupe keys in ONE atomic `MULTI/EXEC` write.
 * 5. Acknowledge ALL message IDs in `EventStreamPort` only AFTER the atomic write succeeds.
 */
export class TelemetryProcessor {
  private readonly eventStream: EventStreamPort;
  private readonly hotStore: HotStorePort;
  private readonly geoIp: GeoIpPort;
  private readonly metrics: TelemetryProcessorMetrics;
  private readonly group: string;
  private readonly consumer: string;
  private readonly batchSize: number;
  private readonly blockMs: number | undefined;
  private readonly dedupeTtlSeconds: number;
  private readonly dedupeWindowSeconds: number;
  private readonly defaultCountryCode: string;

  constructor(options: TelemetryProcessorOptions) {
    this.eventStream = options.eventStream;
    this.hotStore = options.hotStore;
    this.geoIp = options.geoIp;
    this.metrics = options.metrics;
    this.group = options.group;
    this.consumer = options.consumer;
    this.batchSize = options.batchSize;
    this.blockMs = options.blockMs;
    this.dedupeTtlSeconds = options.dedupeTtlSeconds;
    this.dedupeWindowSeconds = options.dedupeWindowSeconds ?? DEFAULT_DEDUPE_WINDOW_SECONDS;
    this.defaultCountryCode = (options.defaultCountryCode ?? DEFAULT_TENANT_COUNTRY_CODE)
      .trim()
      .toUpperCase();
  }

  async process(): Promise<ProcessBatchResult> {
    const messages = await this.eventStream.readGroup({
      group: this.group,
      consumer: this.consumer,
      count: this.batchSize,
      ...(this.blockMs !== undefined ? { blockMs: this.blockMs } : {}),
    });

    if (messages.length === 0) {
      return {
        received: 0,
        processed: 0,
        deduplicated: 0,
        acknowledged: 0,
        vpnMismatches: 0,
      };
    }

    this.metrics.addEventsReceived(messages.length);

    const keyedMessages = messages.map((message) => {
      const windowKey = formatDedupeWindow(message.payload.eventTime, this.dedupeWindowSeconds);
      const dedupeKey = `dedupe:${message.payload.device.id}:${windowKey}`;
      return { message, dedupeKey };
    });

    const uniqueDedupeKeys = [...new Set(keyedMessages.map((entry) => entry.dedupeKey))];
    const existingKeys = await this.hotStore.getExistingDedupeKeys(uniqueDedupeKeys);

    const seenInBatch = new Set<string>();
    const newDedupeKeys: string[] = [];
    const geoIpCache = new Map<string, string | null>();

    const devices = new Map<string, MutableDeviceDelta>();
    const daily = new Map<string, MutableDailyDelta>();
    const printers = new Map<string, MutablePrinterDelta>();
    const userPrints = new Map<string, MutableUserPrintDelta>();

    let processed = 0;
    let deduplicated = 0;
    let vpnMismatches = 0;

    for (const { message, dedupeKey } of keyedMessages) {
      if (existingKeys.has(dedupeKey) || seenInBatch.has(dedupeKey)) {
        deduplicated += 1;
        continue;
      }

      seenInBatch.add(dedupeKey);
      newDedupeKeys.push(dedupeKey);
      processed += 1;

      const event = message.payload;
      const isoDate = event.eventTime.toISOString();
      const date = isoDate.slice(0, 10); // YYYY-MM-DD
      const month = isoDate.slice(0, 7); // YYYY-MM

      const ip = event.locationSignals?.publicIp?.trim() ?? '';
      let geoIpCountry: string | null = null;
      if (ip) {
        if (geoIpCache.has(ip)) {
          geoIpCountry = geoIpCache.get(ip) ?? null;
        } else {
          geoIpCountry = await this.geoIp.lookupCountry(ip);
          geoIpCache.set(ip, geoIpCountry);
        }
      }

      const country = resolveCountryFromSignals(
        event.locationSignals,
        geoIpCountry,
        this.defaultCountryCode,
      );
      if (country.vpnMismatch) {
        vpnMismatches += 1;
      }

      const energy = calculateEnergyDelta(event);
      const displaysJson = JSON.stringify(event.hardware?.displays ?? []);

      // 1. Device monthly aggregate: eco:devices:{clientId}:{YYYY-MM}:{deviceId}
      const deviceKey = `${event.clientId}|${month}|${event.device.id}`;
      let deviceDelta = devices.get(deviceKey);
      if (!deviceDelta) {
        deviceDelta = {
          clientId: event.clientId,
          month,
          deviceId: event.device.id,
          deviceName: event.device.name,
          lastUser: event.device.user,
          displaysJson,
          activeSec: 0,
          afkSec: 0,
          byCountry: {},
        };
        devices.set(deviceKey, deviceDelta);
      }
      deviceDelta.deviceName = event.device.name;
      deviceDelta.lastUser = event.device.user;
      deviceDelta.displaysJson = displaysJson;
      deviceDelta.activeSec += energy.activeSec;
      deviceDelta.afkSec += energy.afkSec;
      addEnergyDelta(deviceDelta.byCountry, country.countryCode, energy);

      // 2. Tenant daily aggregate: eco:daily:{clientId}:{YYYY-MM-DD}
      const dailyKey = `${event.clientId}|${date}`;
      let dailyDelta = daily.get(dailyKey);
      if (!dailyDelta) {
        dailyDelta = {
          clientId: event.clientId,
          date,
          byCountry: {},
          colorPages: 0,
          bwPages: 0,
        };
        daily.set(dailyKey, dailyDelta);
      }
      addEnergyDelta(dailyDelta.byCountry, country.countryCode, energy);

      // 3. Printing aggregates: eco:daily, eco:printers, eco:user_prints
      for (const entry of event.printing) {
        dailyDelta.colorPages += entry.colorPages;
        dailyDelta.bwPages += entry.bwPages;

        const printerNorm = normalizePrinterName(entry.printerName);
        const printerKey = `${event.clientId}|${month}|${printerNorm}`;
        let printerDelta = printers.get(printerKey);
        if (!printerDelta) {
          printerDelta = {
            clientId: event.clientId,
            month,
            printerNorm,
            printerName: entry.printerName,
            lastUser: event.device.user,
            colorPages: 0,
            bwPages: 0,
          };
          printers.set(printerKey, printerDelta);
        }
        printerDelta.printerName = entry.printerName;
        printerDelta.lastUser = event.device.user;
        printerDelta.colorPages += entry.colorPages;
        printerDelta.bwPages += entry.bwPages;

        const userPrintKey = `${event.clientId}|${month}|${event.device.user}`;
        let userPrintDelta = userPrints.get(userPrintKey);
        if (!userPrintDelta) {
          userPrintDelta = {
            clientId: event.clientId,
            month,
            deviceUser: event.device.user,
            colorPages: 0,
            bwPages: 0,
          };
          userPrints.set(userPrintKey, userPrintDelta);
        }
        userPrintDelta.colorPages += entry.colorPages;
        userPrintDelta.bwPages += entry.bwPages;
      }
    }

    if (processed > 0) {
      await this.hotStore.applyBatch({
        dedupeKeys: newDedupeKeys,
        dedupeTtlSeconds: this.dedupeTtlSeconds,
        devices: [...devices.values()] as DeviceMonthlyDelta[],
        daily: [...daily.values()] as DailyDelta[],
        printers: [...printers.values()] as PrinterMonthlyDelta[],
        userPrints: [...userPrints.values()] as UserPrintMonthlyDelta[],
      });
    }

    const messageIds = messages.map((message) => message.id);
    const acknowledged = await this.eventStream.acknowledge(this.group, messageIds);

    this.metrics.incrementBatchesProcessed();
    this.metrics.addEventsProcessed(processed);
    this.metrics.addEventsDeduplicated(deduplicated);
    this.metrics.addVpnMismatches(vpnMismatches);

    return {
      received: messages.length,
      processed,
      deduplicated,
      acknowledged,
      vpnMismatches,
    };
  }
}

function addEnergyDelta(
  target: Record<string, EnergyDelta>,
  countryCode: string,
  energy: { readonly cpuKwh: number; readonly displayKwh: number; readonly afkKwh: number },
): void {
  const existing = target[countryCode];
  if (existing) {
    existing.cpuKwh += energy.cpuKwh;
    existing.displayKwh += energy.displayKwh;
    existing.afkKwh += energy.afkKwh;
  } else {
    target[countryCode] = {
      cpuKwh: energy.cpuKwh,
      displayKwh: energy.displayKwh,
      afkKwh: energy.afkKwh,
    };
  }
}
