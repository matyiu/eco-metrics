import { Module } from '@nestjs/common';
import { PrintingSummaryFinder } from './application/PrintingSummaryFinder.js';
import {
  PRINTER_MONTHLY_READ_REPOSITORY,
  USER_PRINT_MONTHLY_READ_REPOSITORY,
} from './domain/ports.js';
import { PrintingController } from './infrastructure/http/PrintingController.js';
import { MongoPrinterMonthlyReadRepository } from './infrastructure/mongo/MongoPrinterMonthlyReadRepository.js';
import { MongoUserPrintMonthlyReadRepository } from './infrastructure/mongo/MongoUserPrintMonthlyReadRepository.js';

@Module({
  controllers: [PrintingController],
  providers: [
    PrintingSummaryFinder,
    {
      provide: PRINTER_MONTHLY_READ_REPOSITORY,
      useClass: MongoPrinterMonthlyReadRepository,
    },
    {
      provide: USER_PRINT_MONTHLY_READ_REPOSITORY,
      useClass: MongoUserPrintMonthlyReadRepository,
    },
  ],
  exports: [PRINTER_MONTHLY_READ_REPOSITORY],
})
export class PrintingModule {}
