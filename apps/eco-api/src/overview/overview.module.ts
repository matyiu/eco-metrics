import { Module } from '@nestjs/common';
import { OverviewFinder } from './application/OverviewFinder.js';
import {
  EMISSION_FACTOR_READ_REPOSITORY,
  TENANT_DAILY_READ_REPOSITORY,
} from './domain/ports.js';
import { OverviewController } from './infrastructure/http/OverviewController.js';
import { MongoClientProvider } from './infrastructure/mongo/MongoClientProvider.js';
import { MongoEmissionFactorReadRepository } from './infrastructure/mongo/MongoEmissionFactorReadRepository.js';
import { MongoTenantDailyReadRepository } from './infrastructure/mongo/MongoTenantDailyReadRepository.js';

@Module({
  controllers: [OverviewController],
  providers: [
    MongoClientProvider,
    OverviewFinder,
    {
      provide: TENANT_DAILY_READ_REPOSITORY,
      useClass: MongoTenantDailyReadRepository,
    },
    {
      provide: EMISSION_FACTOR_READ_REPOSITORY,
      useClass: MongoEmissionFactorReadRepository,
    },
  ],
})
export class OverviewModule {}
