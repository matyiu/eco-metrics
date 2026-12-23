export interface PrinterMonthlyMetricRecord {
  readonly clientId: string;
  readonly month: string;
  readonly printerNameNormalized: string;
  readonly printerName: string;
  readonly lastUser: string;
  readonly colorPages: number;
  readonly bwPages: number;
  readonly totalPages: number;
}

export interface UserPrintMonthlyMetricRecord {
  readonly clientId: string;
  readonly month: string;
  readonly deviceUser: string;
  readonly colorPages: number;
  readonly bwPages: number;
  readonly totalPages: number;
}

export interface RankedQueryResult<T> {
  readonly items: readonly T[];
  readonly total: number;
}

export const PRINTER_MONTHLY_READ_REPOSITORY = Symbol('PRINTER_MONTHLY_READ_REPOSITORY');
export const USER_PRINT_MONTHLY_READ_REPOSITORY = Symbol('USER_PRINT_MONTHLY_READ_REPOSITORY');

export interface PrinterMonthlyReadRepository {
  findTopByMonth(
    clientId: string,
    month: string,
    page: number,
    limit: number,
  ): Promise<RankedQueryResult<PrinterMonthlyMetricRecord>>;
  findByLastUser(
    clientId: string,
    month: string,
    lastUser: string,
  ): Promise<readonly PrinterMonthlyMetricRecord[]>;
}

export interface UserPrintMonthlyReadRepository {
  countByMonth(clientId: string, month: string): Promise<number>;
  findTopByMonth(
    clientId: string,
    month: string,
    page: number,
    limit: number,
  ): Promise<RankedQueryResult<UserPrintMonthlyMetricRecord>>;
}
