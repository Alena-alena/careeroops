import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { StatsController } from './stats.controller.js';
import { StatsRepository } from './stats.repository.js';
import { StatsService } from './stats.service.js';

// The AI quality page (M7): read-only numbers over what the AI tasks wrote
@Module({
  imports: [AiModule],
  controllers: [StatsController],
  providers: [StatsRepository, StatsService],
})
export class StatsModule {}
