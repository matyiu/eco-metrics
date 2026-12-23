import { Injectable } from '@nestjs/common';
import type { EmissionFactor } from '@eco-metrics/domain';
import type { EmissionFactorReadRepository } from '../../domain/ports.js';
import { MongoClientProvider } from './MongoClientProvider.js';

export const EMISSION_FACTORS_COLLECTION = 'eco_emission_factors';

interface EmissionFactorDocument {
  countryCode: string;
  month: string;
  gCo2ePerKwh: number;
  mgRadioactivePerKwh: number;
  status: 'provisional' | 'final';
  source: string;
}

@Injectable()
export class MongoEmissionFactorReadRepository implements EmissionFactorReadRepository {
  constructor(private readonly mongo: MongoClientProvider) {}

  async findByCountriesAndMonths(
    countryCodes: readonly string[],
    months: readonly string[],
  ): Promise<readonly EmissionFactor[]> {
    if (months.length === 0) return [];

    const normalized = Array.from(
      new Set([...countryCodes.map((code) => code.toUpperCase()), 'DEFAULT']),
    );

    const db = await this.mongo.getDb();
    const docs = await db
      .collection<EmissionFactorDocument>(EMISSION_FACTORS_COLLECTION)
      .find(
        { countryCode: { $in: normalized }, month: { $in: [...months] } },
        {
          projection: {
            _id: 0,
            countryCode: 1,
            month: 1,
            gCo2ePerKwh: 1,
            mgRadioactivePerKwh: 1,
            status: 1,
            source: 1,
          },
        },
      )
      .toArray();

    return docs;
  }
}
