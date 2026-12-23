import { Global, Module } from '@nestjs/common';
import {
  EMISSION_FACTOR_READ_REPOSITORY,
  TENANT_DAILY_READ_REPOSITORY,
} from './domain/ports.js';
import { MongoClientProvider } from './mongo/MongoClientProvider.js';
import { MongoEmissionFactorReadRepository } from './mongo/MongoEmissionFactorReadRepository.js';
import { MongoTenantDailyReadRepository } from './mongo/MongoTenantDailyReadRepository.js';

@Global()
@Module({
  providers: [
    MongoClientProvider,
    {
      provide: TENANT_DAILY_READ_REPOSITORY,
      useClass: MongoTenantDailyReadRepository,
    },
    {
      provide: EMISSION_FACTOR_READ_REPOSITORY,
      useClass: MongoEmissionFactorReadRepository,
    },
  ],
  exports: [
    MongoClientProvider,
    TENANT_DAILY_READ_REPOSITORY,
    EMISSION_FACTOR_READ_REPOSITORY,
  ],
})
export class SharedModule {}
