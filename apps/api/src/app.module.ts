import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LocksModule } from '@nestjs/locks';
import { ResilienceModule } from '@nestjs/resilience';
import { ScheduleModule } from '@nestjs/schedule';
import { validateEnv } from './config/env.js';
import { DbModule } from './db/db.module.js';
import { HealthModule } from './health/health.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { RadarModule } from './radar/radar.module.js';
import {
  JOB_BOARD_POLICY,
  jobBoardPreset,
} from './sources/adapters/job-board-policy.js';
import { SourcesModule } from './sources/sources.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // pnpm --filter runs the app with apps/api as the working directory
      envFilePath: '../../.env',
      expandVariables: true,
      validate: validateEnv,
    }),
    DbModule,
    // Each registered once, here: a second forRoot() would run every
    // scheduled job twice
    ScheduleModule.forRoot(),
    // A lock not renewed for a minute (a crashed process) is free again
    LocksModule.forRoot({ ttl: '1m' }),
    ResilienceModule.forRoot({
      presets: { [JOB_BOARD_POLICY]: jobBoardPreset },
    }),
    HealthModule,
    SourcesModule,
    IngestionModule,
    JobsModule,
    RadarModule,
    ProfileModule,
  ],
})
export class AppModule {}
