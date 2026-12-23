import type { HotStoreFlushPort } from '@eco-metrics/domain';
import { Redis } from 'ioredis';

export interface RedisHotStoreFlushOptions {
  readonly url: string;
  readonly scanCount?: number;
}

export class RedisHotStoreFlush implements HotStoreFlushPort {
  private readonly redis: Redis;
  private readonly scanCount: number;

  constructor(options: RedisHotStoreFlushOptions) {
    this.redis = new Redis(options.url);
    this.scanCount = options.scanCount ?? 200;
  }

  async scanKeys(pattern: string): Promise<readonly string[]> {
    const keys: string[] = [];
    let cursor = '0';

    do {
      const [nextCursor, batch] = await this.redis.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        this.scanCount,
      );
      cursor = nextCursor;
      keys.push(...batch);
    } while (cursor !== '0');

    return keys;
  }

  async renameToFlushing(key: string, jobId: string): Promise<string | null> {
    const target = `${key}:flushing:${jobId}`;
    try {
      await this.redis.rename(key, target);
      return target;
    } catch (error) {
      if (error instanceof Error && error.message.includes('no such key')) {
        return null;
      }
      throw error;
    }
  }

  async readHash(key: string): Promise<Record<string, string>> {
    return this.redis.hgetall(key);
  }

  async deleteKey(key: string): Promise<void> {
    await this.redis.del(key);
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
