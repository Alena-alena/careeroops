import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LocksModule } from '@nestjs/locks';
import { ResilienceModule } from '@nestjs/resilience';
import { ScheduleModule } from '@nestjs/schedule';
import { LocalDisk, StorageModule } from '@nestjs/storage';
import { LoggerModule } from 'nestjs-pino';
import { resolve } from 'node:path';
import { AiModule } from './ai/ai.module.js';
import { loggerParams } from './common/logger.js';
import { type Env, validateEnv } from './config/env.js';
import { DbModule } from './db/db.module.js';
import { HealthModule } from './health/health.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { LetterModule } from './letter/letter.module.js';
import { ResumeModule } from './resume/resume.module.js';
import { RadarModule } from './radar/radar.module.js';
import { RatesModule } from './rates/rates.module.js';
import {
  JOB_BOARD_POLICY,
  jobBoardPreset,
} from './sources/adapters/job-board-policy.js';
import { SourcesModule } from './sources/sources.module.js';
import { StatsModule } from './stats/stats.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // pnpm --filter runs the app with apps/api as the working directory
      envFilePath: '../../.env',
      expandVariables: true,
      validate: validateEnv,
    }),
    // Structured logs: a line per request with its id (common/logger.ts)
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        loggerParams({
          LOG_LEVEL: config.get('LOG_LEVEL', { infer: true }),
          LOG_FORMAT: config.get('LOG_FORMAT', { infer: true }),
        }),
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
    // Uploaded files on one disk: a folder now; an S3 disk when deployed
    // somewhere without a lasting disk. Tests replace it with InMemoryDisk.
    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        default: 'files',
        disks: {
          files: new LocalDisk({
            // Relative to apps/api, from src/ and dist/ alike
            root: resolve(
              import.meta.dirname,
              '..',
              config.get('FILES_DIR', { infer: true }),
            ),
          }),
        },
      }),
    }),
    HealthModule,
    SourcesModule,
    IngestionModule,
    JobsModule,
    RadarModule,
    ProfileModule,
    ResumeModule,
    LetterModule,
    StatsModule,
    AiModule,
    RatesModule,
  ],
})
export class AppModule {}
