import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { HealthService } from './health.service.js';

export type HealthStatus = {
  status: 'ok' | 'error';
  api: 'ok';
  db: 'ok' | 'down';
};

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  async check(): Promise<HealthStatus> {
    const dbUp = await this.health.isDbUp();
    const body: HealthStatus = {
      status: dbUp ? 'ok' : 'error',
      api: 'ok',
      db: dbUp ? 'ok' : 'down',
    };
    // 503 so load balancers and Docker see "not ready", the body says why
    if (!dbUp) throw new ServiceUnavailableException(body);
    return body;
  }
}
