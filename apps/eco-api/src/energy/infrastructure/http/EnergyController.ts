import { BadRequestException, Controller, Get, Headers, Param, Query } from '@nestjs/common';
import { formatUtcMonth } from '@eco-metrics/domain';
import { z } from 'zod';
import { PaginationQuerySchema } from '../../../shared/domain/pagination.js';
import {
  DeviceDetailFinder,
  type DeviceDetailResponse,
} from '../../application/DeviceDetailFinder.js';
import {
  ENERGY_RANKING_SORT_BY,
  EnergyRankingsFinder,
  type EnergyRankingsResponse,
} from '../../application/EnergyRankingsFinder.js';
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

const RankingsQuerySchema = PaginationQuerySchema.extend({
  month: MonthSchema.optional(),
  sortBy: z.enum(ENERGY_RANKING_SORT_BY).default('co2'),
});

@Controller('v1/eco')
export class EnergyController {
  constructor(
    private readonly summaryFinder: EnergySummaryFinder,
    private readonly rankingsFinder: EnergyRankingsFinder,
    private readonly deviceDetailFinder: DeviceDetailFinder,
  ) {}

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

  @Get('energy/rankings')
  async getRankings(
    @Headers('x-client-id') clientIdHeader?: string,
    @Query('month') monthQuery?: string,
    @Query('sortBy') sortByQuery?: string,
    @Query('page') pageQuery?: string,
    @Query('limit') limitQuery?: string,
  ): Promise<EnergyRankingsResponse> {
    const parsed = RankingsQuerySchema.safeParse({
      month: monthQuery,
      sortBy: sortByQuery,
      page: pageQuery,
      limit: limitQuery,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const month = parsed.data.month ?? formatUtcMonth(new Date());
    const clientId =
      clientIdHeader?.trim() || process.env['DEFAULT_CLIENT_ID'] || 'demo-tenant-01';

    return this.rankingsFinder.find({
      clientId,
      month,
      sortBy: parsed.data.sortBy,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  }

  @Get('devices/:deviceId')
  async getDeviceDetail(
    @Param('deviceId') deviceId: string,
    @Headers('x-client-id') clientIdHeader?: string,
    @Query('month') monthQuery?: string,
  ): Promise<DeviceDetailResponse> {
    const parsed = SummaryQuerySchema.safeParse({ month: monthQuery });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const month = parsed.data.month ?? formatUtcMonth(new Date());
    const clientId =
      clientIdHeader?.trim() || process.env['DEFAULT_CLIENT_ID'] || 'demo-tenant-01';

    return this.deviceDetailFinder.find({ clientId, month, deviceId });
  }
}
