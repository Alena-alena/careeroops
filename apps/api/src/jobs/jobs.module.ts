import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { JobsController } from './jobs.controller.js';
import { FeedRepository } from './feed.repository.js';
import { JobsService } from './jobs.service.js';

// The feed: reading jobs and my status and note of each
@Module({
  // A job's page shows how my profile fits it (FitService)
  imports: [AiModule],
  controllers: [JobsController],
  providers: [JobsService, FeedRepository],
})
export class JobsModule {}
