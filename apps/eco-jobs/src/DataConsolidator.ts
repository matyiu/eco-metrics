import { randomUUID } from 'node:crypto';
import type { HotStoreFlushPort, PrimaryDbPort } from '@eco-metrics/domain';
import { DataConsolidatorMetrics } from './DataConsolidatorMetrics.js';
import {
  isFlushingKey,
  parseDailyHash,
  parseDeviceHash,
  parseEcoKey,
  parsePrinterHash,
  parseUserPrintHash,
  type ParsedEcoKey,
} from './hash-parser.js';

export interface DataConsolidatorLogger {
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

export interface DataConsolidatorOptions {
  readonly keyPattern?: string;
  readonly logger?: DataConsolidatorLogger;
  readonly metrics?: DataConsolidatorMetrics;
  readonly createJobId?: () => string;
}

export interface ConsolidationResult {
  readonly jobId: string;
  readonly scanned: number;
  readonly flushed: number;
  readonly retried: number;
  readonly skippedMissing: number;
  readonly skippedUnknown: number;
  readonly failed: number;
}

const defaultLogger: DataConsolidatorLogger = {
  warn(message, context) {
    console.warn(message, context ?? {});
  },
  error(message, context) {
    console.error(message, context ?? {});
  },
};

export class DataConsolidator {
  private readonly keyPattern: string;
  private readonly logger: DataConsolidatorLogger;
  private readonly metrics: DataConsolidatorMetrics;
  private readonly createJobId: () => string;

  constructor(
    private readonly hotStoreFlush: HotStoreFlushPort,
    private readonly primaryDb: PrimaryDbPort,
    options: DataConsolidatorOptions = {},
  ) {
    this.keyPattern = options.keyPattern ?? 'eco:*';
    this.logger = options.logger ?? defaultLogger;
    this.metrics = options.metrics ?? new DataConsolidatorMetrics();
    this.createJobId = options.createJobId ?? randomUUID;
  }

  async consolidate(): Promise<ConsolidationResult> {
    const jobId = this.createJobId();
    this.metrics.incrementRuns();

    const allKeys = await this.hotStoreFlush.scanKeys(this.keyPattern);
    this.metrics.addKeysScanned(allKeys.length);

    const flushingKeys: string[] = [];
    const activeKeys: string[] = [];

    for (const key of allKeys) {
      if (isFlushingKey(key)) {
        flushingKeys.push(key);
      } else {
        activeKeys.push(key);
      }
    }

    let flushed = 0;
    let retried = 0;
    let skippedMissing = 0;
    let skippedUnknown = 0;
    let failed = 0;

    for (const key of flushingKeys) {
      const outcome = await this.flushExistingKey(key, true);
      if (outcome === 'ok') {
        retried += 1;
        flushed += 1;
      } else if (outcome === 'missing') {
        skippedMissing += 1;
      } else if (outcome === 'unknown') {
        skippedUnknown += 1;
      } else {
        failed += 1;
      }
    }

    for (const key of activeKeys) {
      const parsedKey = parseEcoKey(key);
      if (!parsedKey) {
        skippedUnknown += 1;
        this.metrics.incrementKeysSkippedUnknown();
        continue;
      }

      const flushingKey = await this.hotStoreFlush.renameToFlushing(key, jobId);
      if (!flushingKey) {
        skippedMissing += 1;
        this.metrics.incrementKeysSkippedMissing();
        continue;
      }

      const outcome = await this.persistAndDelete(flushingKey, parsedKey);
      if (outcome === 'ok') {
        flushed += 1;
      } else if (outcome === 'missing') {
        skippedMissing += 1;
      } else {
        failed += 1;
      }
    }

    return {
      jobId,
      scanned: allKeys.length,
      flushed,
      retried,
      skippedMissing,
      skippedUnknown,
      failed,
    };
  }

  private async flushExistingKey(
    flushingKey: string,
    isRetry: boolean,
  ): Promise<'ok' | 'missing' | 'unknown' | 'failed'> {
    const parsedKey = parseEcoKey(flushingKey);
    if (!parsedKey) {
      this.logger.warn('Skipping unknown flushing key', { flushingKey });
      this.metrics.incrementKeysSkippedUnknown();
      return 'unknown';
    }

    const outcome = await this.persistAndDelete(flushingKey, parsedKey);
    if (outcome === 'ok' && isRetry) {
      this.metrics.incrementKeysRetried();
    }
    return outcome;
  }

  private async persistAndDelete(
    flushingKey: string,
    parsedKey: ParsedEcoKey,
  ): Promise<'ok' | 'missing' | 'failed'> {
    try {
      const hash = await this.hotStoreFlush.readHash(flushingKey);
      if (Object.keys(hash).length === 0) {
        await this.hotStoreFlush.deleteKey(flushingKey);
        this.metrics.incrementKeysSkippedMissing();
        return 'missing';
      }

      await this.applyDelta(parsedKey, hash);
      await this.hotStoreFlush.deleteKey(flushingKey);
      this.metrics.incrementKeysFlushed();
      return 'ok';
    } catch (error) {
      this.metrics.incrementKeysFailed();
      this.logger.error('Failed to consolidate key; keeping flushing key for retry', {
        flushingKey,
        error: error instanceof Error ? error.message : String(error),
      });
      return 'failed';
    }
  }

  private async applyDelta(parsedKey: ParsedEcoKey, hash: Record<string, string>): Promise<void> {
    switch (parsedKey.kind) {
      case 'device':
        await this.primaryDb.applyDeviceMonthlyDelta(parseDeviceHash(parsedKey, hash));
        return;
      case 'daily':
        await this.primaryDb.applyTenantDailyDelta(parseDailyHash(parsedKey, hash));
        return;
      case 'printer':
        await this.primaryDb.applyPrinterMonthlyDelta(parsePrinterHash(parsedKey, hash));
        return;
      case 'user_print':
        await this.primaryDb.applyUserPrintMonthlyDelta(parseUserPrintHash(parsedKey, hash));
        return;
    }
  }
}
