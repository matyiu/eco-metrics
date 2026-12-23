import { Module } from '@nestjs/common';
import { HealthController } from './health/HealthController.js';
import { OverviewModule } from './overview/overview.module.js';
import { PrintingModule } from './printing/printing.module.js';
import { SharedModule } from './shared/shared.module.js';

@Module({
  imports: [SharedModule, OverviewModule, PrintingModule],
  controllers: [HealthController],
})
export class AppModule {}
