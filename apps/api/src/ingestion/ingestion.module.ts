import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { MatchingModule } from '../matching/matching.module.js';
import { SourcesModule } from '../sources/sources.module.js';
import { JobsRepository } from './jobs.repository.js';
import { RunsRepository } from './runs.repository.js';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';

@Module({
  // Sources and adapters come from SourcesModule; it doesn't import this
  // module back, so there is no cycle
  imports: [SourcesModule, MatchingModule, AiModule],
  controllers: [SyncController],
  providers: [SyncService, JobsRepository, RunsRepository],
  // The radar (RadarModule) syncs every watched source through it
  exports: [SyncService],
})
export class IngestionModule {}
