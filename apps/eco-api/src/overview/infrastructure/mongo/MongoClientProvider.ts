import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { type Db, MongoClient } from 'mongodb';

@Injectable()
export class MongoClientProvider implements OnModuleDestroy {
  private readonly url: string;
  private readonly dbName: string;
  private readonly client: MongoClient;
  private db: Db | null = null;

  constructor() {
    this.url = process.env['PRIMARY_DB_URL'] ?? 'mongodb://localhost:27017/eco_metrics';
    this.dbName = process.env['PRIMARY_DB_NAME'] ?? 'eco_metrics';
    this.client = new MongoClient(this.url);
  }

  async getDb(): Promise<Db> {
    if (!this.db) {
      await this.client.connect();
      this.db = this.client.db(this.dbName);
    }
    return this.db;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.close();
    this.db = null;
  }
}
