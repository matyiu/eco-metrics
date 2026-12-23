export interface HotStoreFlushPort {
  scanKeys(pattern: string): Promise<readonly string[]>;
  renameToFlushing(key: string, jobId: string): Promise<string | null>;
  readHash(key: string): Promise<Record<string, string>>;
  deleteKey(key: string): Promise<void>;
  close(): Promise<void>;
}
