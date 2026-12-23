import { Injectable } from '@nestjs/common';
import type { DisplaySpec, EnergyDelta } from '@eco-metrics/domain';
import { MongoClientProvider } from '../../../shared/mongo/MongoClientProvider.js';
import type {
  DeviceMonthlyMetricRecord,
  DeviceMonthlyReadRepository,
} from '../../domain/ports.js';

export const DEVICE_MONTHLY_COLLECTION = 'eco_device_monthly_metrics';

interface DeviceMonthlyDocument {
  clientId: string;
  month: string;
  deviceId: string;
  deviceName?: string;
  lastUser?: string;
  activeSeconds?: number;
  afkSeconds?: number;
  displays?: DisplaySpec[];
  byCountry?: Record<string, Partial<EnergyDelta>>;
}

function mapDoc(doc: DeviceMonthlyDocument): DeviceMonthlyMetricRecord {
  return {
    clientId: doc.clientId,
    month: doc.month,
    deviceId: doc.deviceId,
    deviceName: doc.deviceName ?? doc.deviceId,
    lastUser: doc.lastUser ?? 'Unknown',
    activeSeconds: doc.activeSeconds ?? 0,
    afkSeconds: doc.afkSeconds ?? 0,
    displays: doc.displays ?? [],
    byCountry: doc.byCountry ?? {},
  };
}

@Injectable()
export class MongoDeviceMonthlyReadRepository implements DeviceMonthlyReadRepository {
  constructor(private readonly mongo: MongoClientProvider) {}

  async countByMonth(clientId: string, month: string): Promise<number> {
    const db = await this.mongo.getDb();
    return db
      .collection<DeviceMonthlyDocument>(DEVICE_MONTHLY_COLLECTION)
      .countDocuments({ clientId, month });
  }

  async findAllByMonth(
    clientId: string,
    month: string,
  ): Promise<readonly DeviceMonthlyMetricRecord[]> {
    const db = await this.mongo.getDb();
    const docs = await db
      .collection<DeviceMonthlyDocument>(DEVICE_MONTHLY_COLLECTION)
      .find(
        { clientId, month },
        {
          projection: {
            _id: 0,
            clientId: 1,
            month: 1,
            deviceId: 1,
            deviceName: 1,
            lastUser: 1,
            activeSeconds: 1,
            afkSeconds: 1,
            displays: 1,
            byCountry: 1,
          },
        },
      )
      .toArray();

    return docs.map(mapDoc);
  }

  async findByDeviceId(
    clientId: string,
    month: string,
    deviceId: string,
  ): Promise<DeviceMonthlyMetricRecord | null> {
    const db = await this.mongo.getDb();
    const doc = await db
      .collection<DeviceMonthlyDocument>(DEVICE_MONTHLY_COLLECTION)
      .findOne(
        { clientId, month, deviceId },
        {
          projection: {
            _id: 0,
            clientId: 1,
            month: 1,
            deviceId: 1,
            deviceName: 1,
            lastUser: 1,
            activeSeconds: 1,
            afkSeconds: 1,
            displays: 1,
            byCountry: 1,
          },
        },
      );

    return doc ? mapDoc(doc) : null;
  }
}
