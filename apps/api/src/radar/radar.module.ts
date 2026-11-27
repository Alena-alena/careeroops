import { Module } from '@nestjs/common';
import { IngestionModule } from '../ingestion/ingestion.module.js';
import { SourcesModule } from '../sources/sources.module.js';
import { DrizzleLockStore } from './drizzle-lock-store.js';
import { RadarController } from './radar.controller.js';
import { RadarRepository } from './radar.repository.js';
import { RadarService } from './radar.service.js';

// The daily radar: the schedule, the catch-up at startup, "Sync all now",
// and the record of every run. ScheduleModule, LocksModule and
// ResilienceModule are registered once, in AppModule.
@Module({
  imports: [SourcesModule, IngestionModule],
  controllers: [RadarController],
  providers: [RadarService, RadarRepository, DrizzleLockStore],
})
export class RadarModule {}
