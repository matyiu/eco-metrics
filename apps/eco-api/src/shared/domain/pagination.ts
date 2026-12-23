import { z } from 'zod';

export const TOP_RANKING_CAP = 100;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(TOP_RANKING_CAP).default(20),
});

export interface PaginationMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
}

export interface PaginatedResponse<T> {
  readonly items: readonly T[];
  readonly pagination: PaginationMeta;
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  rawTotal: number,
): PaginationMeta {
  return {
    page,
    limit,
    total: Math.min(Math.max(0, rawTotal), TOP_RANKING_CAP),
  };
}

export function paginateTopItems<T>(
  sortedItems: readonly T[],
  page: number,
  limit: number,
): PaginatedResponse<T> {
  const capped = sortedItems.slice(0, TOP_RANKING_CAP);
  const start = (page - 1) * limit;
  return {
    items: capped.slice(start, start + limit),
    pagination: buildPaginationMeta(page, limit, capped.length),
  };
}
