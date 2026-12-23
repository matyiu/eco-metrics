import { Module } from '@nestjs/common';
import { OverviewFinder } from './application/OverviewFinder.js';
import { OverviewController } from './infrastructure/http/OverviewController.js';

@Module({
  controllers: [OverviewController],
  providers: [OverviewFinder],
})
export class OverviewModule {}
