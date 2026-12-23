import { BadRequestException, Controller, Get, Headers, Query } from '@nestjs/common';
import { formatUtcMonth } from '@eco-metrics/domain';
import { z } from 'zod';
import {
  OverviewFinder,
  type OverviewResponse,
} from '../../application/OverviewFinder.js';

const OverviewQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be formatted as YYYY-MM')
    .optional(),
  year: z
    .string()
    .regex(/^\d{4}$/, 'year must be formatted as YYYY')
    .optional(),
});

@Controller('v1/eco/overview')
export class OverviewController {
  constructor(private readonly overviewFinder: OverviewFinder) {}

  @Get()
  async getOverview(
    @Headers('x-client-id') clientIdHeader?: string,
    @Query('month') monthQuery?: string,
    @Query('year') yearQuery?: string,
  ): Promise<OverviewResponse> {
    const parsed = OverviewQuerySchema.safeParse({ month: monthQuery, year: yearQuery });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const defaultMonth = formatUtcMonth(new Date());
    const month = parsed.data.month ?? defaultMonth;
    const year = parsed.data.year ?? month.slice(0, 4);
    const clientId =
      clientIdHeader?.trim() || process.env['DEFAULT_CLIENT_ID'] || 'demo-tenant-01';

    return this.overviewFinder.find({ clientId, month, year });
  }
}
