import { BadRequestException, Controller, Get, Headers, Query } from '@nestjs/common';
import { formatUtcMonth } from '@eco-metrics/domain';
import { z } from 'zod';
import { PaginationQuerySchema } from '../../../shared/domain/pagination.js';
import {
  PrintingRankingsFinder,
  type PrintingRankingsResponse,
} from '../../application/PrintingRankingsFinder.js';
import {
  PrintingSummaryFinder,
  type PrintingSummaryResponse,
} from '../../application/PrintingSummaryFinder.js';

const MonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be formatted as YYYY-MM');

const SummaryQuerySchema = z.object({
  month: MonthSchema.optional(),
  year: z
    .string()
    .regex(/^\d{4}$/, 'year must be formatted as YYYY')
    .optional(),
});

const RankingsQuerySchema = PaginationQuerySchema.extend({
  month: MonthSchema.optional(),
  by: z.enum(['printers', 'users']).default('printers'),
});

@Controller('v1/eco/printing')
export class PrintingController {
  constructor(
    private readonly summaryFinder: PrintingSummaryFinder,
    private readonly rankingsFinder: PrintingRankingsFinder,
  ) {}

  @Get('summary')
  async getSummary(
    @Headers('x-client-id') clientIdHeader?: string,
    @Query('month') monthQuery?: string,
    @Query('year') yearQuery?: string,
  ): Promise<PrintingSummaryResponse> {
    const parsed = SummaryQuerySchema.safeParse({ month: monthQuery, year: yearQuery });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const defaultMonth = formatUtcMonth(new Date());
    const month = parsed.data.month ?? defaultMonth;
    const year = parsed.data.year ?? month.slice(0, 4);
    const clientId =
      clientIdHeader?.trim() || process.env['DEFAULT_CLIENT_ID'] || 'demo-tenant-01';

    return this.summaryFinder.find({ clientId, month, year });
  }

  @Get('rankings')
  async getRankings(
    @Headers('x-client-id') clientIdHeader?: string,
    @Query('month') monthQuery?: string,
    @Query('by') byQuery?: string,
    @Query('page') pageQuery?: string,
    @Query('limit') limitQuery?: string,
  ): Promise<PrintingRankingsResponse> {
    const parsed = RankingsQuerySchema.safeParse({
      month: monthQuery,
      by: byQuery,
      page: pageQuery,
      limit: limitQuery,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const defaultMonth = formatUtcMonth(new Date());
    const month = parsed.data.month ?? defaultMonth;
    const clientId =
      clientIdHeader?.trim() || process.env['DEFAULT_CLIENT_ID'] || 'demo-tenant-01';

    return this.rankingsFinder.find({
      clientId,
      month,
      by: parsed.data.by,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  }
}
