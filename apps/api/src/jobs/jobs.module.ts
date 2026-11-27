import { Module } from '@nestjs/common';
import { JobsController } from './jobs.controller.js';
import { FeedRepository } from './feed.repository.js';
import { JobsService } from './jobs.service.js';

// The feed: reading jobs and my status and note of each
@Module({
  controllers: [JobsController],
  providers: [JobsService, FeedRepository],
})
export class JobsModule {}
