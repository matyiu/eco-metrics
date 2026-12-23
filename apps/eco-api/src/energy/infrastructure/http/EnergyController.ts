import { BadRequestException, Controller, Get, Headers, Query } from '@nestjs/common';
import { formatUtcMonth } from '@eco-metrics/domain';
import { z } from 'zod';
import {
  EnergySummaryFinder,
  type EnergySummaryResponse,
} from '../../application/EnergySummaryFinder.js';

const MonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be formatted as YYYY-MM');

const SummaryQuerySchema = z.object({
  month: MonthSchema.optional(),
});

@Controller('v1/eco')
export class EnergyController {
  constructor(private readonly summaryFinder: EnergySummaryFinder) {}

  @Get('energy/summary')
  async getSummary(
    @Headers('x-client-id') clientIdHeader?: string,
    @Query('month') monthQuery?: string,
  ): Promise<EnergySummaryResponse> {
    const parsed = SummaryQuerySchema.safeParse({ month: monthQuery });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const month = parsed.data.month ?? formatUtcMonth(new Date());
    const clientId =
      clientIdHeader?.trim() || process.env['DEFAULT_CLIENT_ID'] || 'demo-tenant-01';

    return this.summaryFinder.find({ clientId, month });
  }
}
