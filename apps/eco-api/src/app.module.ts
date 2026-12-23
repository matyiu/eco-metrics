import { Module } from '@nestjs/common';
import { HealthController } from './health/HealthController.js';
import { OverviewModule } from './overview/overview.module.js';

@Module({
  imports: [OverviewModule],
  controllers: [HealthController],
})
export class AppModule {}
