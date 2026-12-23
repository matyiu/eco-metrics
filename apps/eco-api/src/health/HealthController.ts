import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  readonly status: 'ok';
  readonly service: 'eco-api';
  readonly timestamp: string;
}

@Controller('v1/eco/health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'eco-api',
      timestamp: new Date().toISOString(),
    };
  }
}
