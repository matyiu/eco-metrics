import { Module } from '@nestjs/common';
import { PrintingModule } from '../printing/printing.module.js';
import { EnergyRankingsFinder } from './application/EnergyRankingsFinder.js';
import { EnergySummaryFinder } from './application/EnergySummaryFinder.js';
import { DEVICE_MONTHLY_READ_REPOSITORY } from './domain/ports.js';
import { EnergyController } from './infrastructure/http/EnergyController.js';
import { MongoDeviceMonthlyReadRepository } from './infrastructure/mongo/MongoDeviceMonthlyReadRepository.js';

@Module({
  imports: [PrintingModule],
  controllers: [EnergyController],
  providers: [
    EnergySummaryFinder,
    EnergyRankingsFinder,
    {
      provide: DEVICE_MONTHLY_READ_REPOSITORY,
      useClass: MongoDeviceMonthlyReadRepository,
    },
  ],
})
export class EnergyModule {}
