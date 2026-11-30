import { Controller, Get } from '@nestjs/common';
import { StatsService } from './stats.service.js';

@Controller('stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  // The AI quality page: agreement with my feedback, cost against the
  // budget, and reading accuracy from the latest eval run
  @Get('ai')
  ai() {
    return this.stats.ai();
  }
}
