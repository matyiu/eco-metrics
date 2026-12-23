import type { HotStoreBatchUpdate, HotStorePort } from '@eco-metrics/domain';
import { Redis } from 'ioredis';

export interface RedisHotStoreOptions {
  readonly url: string;
}

/**
 * DIP adapter backed by `redis-hot-store` (ADR-01, ADR-02, ADR-04).
 *
 * Uses one batched `MGET` for idempotency checks and one atomic `MULTI/EXEC`
 * block for `eco:*` Hash deltas + `dedupe:*` keys with TTL.
 */
export class RedisHotStore implements HotStorePort {
  private readonly redis: Redis;

  constructor(options: RedisHotStoreOptions) {
    this.redis = new Redis(options.url);
  }

  async getExistingDedupeKeys(keys: readonly string[]): Promise<ReadonlySet<string>> {
    if (keys.length === 0) {
      return new Set();
    }

    const values = await this.redis.mget(...keys);
    const existing = new Set<string>();
    for (let i = 0; i < keys.length; i += 1) {
      if (values[i] !== null && values[i] !== undefined) {
        existing.add(keys[i]!);
      }
    }
    return existing;
  }

  async applyBatch(batch: HotStoreBatchUpdate): Promise<void> {
    const multi = this.redis.multi();

    for (const device of batch.devices) {
      const key = `eco:devices:${device.clientId}:${device.month}:${device.deviceId}`;
      if (device.activeSec !== 0) {
        multi.hincrby(key, 'activeSec', device.activeSec);
      }
      if (device.afkSec !== 0) {
        multi.hincrby(key, 'afkSec', device.afkSec);
      }
      for (const [country, energy] of Object.entries(device.byCountry)) {
        if (energy.cpuKwh !== 0) {
          multi.hincrbyfloat(key, `cpuKwh:${country}`, energy.cpuKwh);
        }
        if (energy.displayKwh !== 0) {
          multi.hincrbyfloat(key, `displayKwh:${country}`, energy.displayKwh);
        }
        if (energy.afkKwh !== 0) {
          multi.hincrbyfloat(key, `afkKwh:${country}`, energy.afkKwh);
        }
      }
      multi.hset(
        key,
        'deviceName',
        device.deviceName,
        'lastUser',
        device.lastUser,
        'displaysJson',
        device.displaysJson,
      );
    }

    for (const day of batch.daily) {
      const key = `eco:daily:${day.clientId}:${day.date}`;
      for (const [country, energy] of Object.entries(day.byCountry)) {
        if (energy.cpuKwh !== 0) {
          multi.hincrbyfloat(key, `cpuKwh:${country}`, energy.cpuKwh);
        }
        if (energy.displayKwh !== 0) {
          multi.hincrbyfloat(key, `displayKwh:${country}`, energy.displayKwh);
        }
        if (energy.afkKwh !== 0) {
          multi.hincrbyfloat(key, `afkKwh:${country}`, energy.afkKwh);
        }
      }
      if (day.colorPages !== 0) {
        multi.hincrby(key, 'colorPages', day.colorPages);
      }
      if (day.bwPages !== 0) {
        multi.hincrby(key, 'bwPages', day.bwPages);
      }
    }

    for (const printer of batch.printers) {
      const key = `eco:printers:${printer.clientId}:${printer.month}:${printer.printerNorm}`;
      if (printer.colorPages !== 0) {
        multi.hincrby(key, 'colorPages', printer.colorPages);
      }
      if (printer.bwPages !== 0) {
        multi.hincrby(key, 'bwPages', printer.bwPages);
      }
      multi.hset(key, 'printerName', printer.printerName, 'lastUser', printer.lastUser);
    }

    for (const userPrint of batch.userPrints) {
      const key = `eco:user_prints:${userPrint.clientId}:${userPrint.month}:${userPrint.deviceUser}`;
      if (userPrint.colorPages !== 0) {
        multi.hincrby(key, 'colorPages', userPrint.colorPages);
      }
      if (userPrint.bwPages !== 0) {
        multi.hincrby(key, 'bwPages', userPrint.bwPages);
      }
    }

    for (const dedupeKey of batch.dedupeKeys) {
      multi.set(dedupeKey, '1', 'EX', batch.dedupeTtlSeconds);
    }

    const results = await multi.exec();
    if (results === null) {
      throw new Error('RedisHotStore MULTI/EXEC transaction returned null');
    }

    for (const [error] of results) {
      if (error) {
        throw error;
      }
    }
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
