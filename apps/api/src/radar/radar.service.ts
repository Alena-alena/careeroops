import {
  ConflictException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Locks, type Lock } from '@nestjs/locks';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import type { Env } from '../config/env.js';
import { SyncService } from '../ingestion/sync.service.js';
import { SourcesRepository } from '../sources/sources.repository.js';
import {
  RadarRepository,
  type RadarRunView,
  type RadarSummary,
  type RadarTrigger,
} from './radar.repository.js';
import { lastScheduledAt } from './schedule.js';

// One radar run at a time: the scheduled one, the catch-up and "Sync all
// now" all take this lock, kept in Postgres, so they never overlap
export const RADAR_LOCK = 'radar:run';

// The radar: every morning it syncs each watched source, one after another.
// A source that fails is recorded (its own ingest_run says why) and the
// others go on: one broken board never stops the radar.
@Injectable()
export class RadarService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RadarService.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly scheduler: SchedulerRegistry,
    private readonly locks: Locks,
    private readonly sources: SourcesRepository,
    private readonly sync: SyncService,
    private readonly runs: RadarRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const interrupted = await this.runs.failInterrupted();
    if (interrupted > 0) {
      this.logger.warn(`Marked ${interrupted} interrupted radar runs failed`);
    }

    const cron = this.config.get('INGEST_CRON', { infer: true });
    if (cron === 'off') return;
    const timeZone = this.config.get('INGEST_TZ', { infer: true });

    // Registered here, from the validated config, rather than with @Cron(),
    // whose expression would be read from process.env at import time
    const job = CronJob.from({
      cronTime: cron,
      timeZone,
      onTick: () => void this.runInBackground('schedule'),
    });
    this.scheduler.addCronJob('radar', job);
    job.start();

    // The API was down at a scheduled time: run now instead of waiting a day
    const missed = lastScheduledAt(cron, timeZone, new Date());
    const last = await this.runs.lastCompletedStart();
    if (missed && (!last || last < missed)) {
      this.logger.log(`Missed the run of ${missed.toISOString()}: catching up`);
      void this.runInBackground('catch_up');
    }
  }

  // Starts a run and returns its row right away; the run goes on in the
  // background (a few minutes for dozens of boards). 409 while one runs.
  async start(trigger: RadarTrigger): Promise<RadarRunView> {
    const lock = await this.locks.acquire(RADAR_LOCK);
    if (!lock) {
      throw new ConflictException({
        code: 'radar_busy',
        message: 'The radar is already running: wait for it to finish',
      });
    }
    try {
      const run = await this.runs.start(trigger);
      void this.runAll(run, lock);
      return run;
    } catch (err) {
      await lock.release();
      throw err;
    }
  }

  // The scheduled tick and the catch-up: a busy radar is not an error there
  private async runInBackground(trigger: RadarTrigger): Promise<void> {
    try {
      await this.start(trigger);
    } catch (err) {
      if (err instanceof ConflictException) {
        this.logger.log(`Skipped the ${trigger} run: one is in progress`);
      } else {
        this.logger.error(`Could not start the ${trigger} run`, err as Error);
      }
    }
  }

  // Holds the lock for the whole run (it renews itself) and releases it at
  // the end, whatever happened
  private async runAll(run: RadarRunView, lock: Lock): Promise<void> {
    const summary: RadarSummary = {
      status: 'succeeded',
      sourcesTotal: 0,
      sourcesFailed: 0,
      newCount: 0,
      closedCount: 0,
    };
    try {
      const watched = (await this.sources.list()).filter((s) => !s.paused);
      summary.sourcesTotal = watched.length;
      for (const source of watched) {
        // The lock is lost only if this process stopped renewing it: another
        // run may hold it now, so this one stops
        if (lock.signal.aborted) break;
        try {
          const done = await this.sync.syncSource(source.id);
          summary.newCount += done.newCount;
          summary.closedCount += done.closedCount;
        } catch (err) {
          summary.sourcesFailed++;
          this.logger.warn(
            `Radar run ${run.id}: source ${source.id} failed: ${(err as Error).message}`,
          );
        }
      }
      summary.status =
        summary.sourcesFailed === 0
          ? 'succeeded'
          : summary.sourcesFailed === summary.sourcesTotal
            ? 'failed'
            : 'partial';
    } catch (err) {
      // Reading the sources failed: nothing ran
      summary.status = 'failed';
      this.logger.error(`Radar run ${run.id} failed`, err as Error);
    } finally {
      await this.runs
        .finish(run.id, summary)
        .catch((err: Error) =>
          this.logger.error(`Could not record radar run ${run.id}`, err),
        );
      await lock.release().catch(() => undefined);
    }
    this.logger.log(
      `Radar run ${run.id} ${summary.status}: ${summary.sourcesTotal - summary.sourcesFailed} of ${summary.sourcesTotal} sources, ${summary.newCount} new, ${summary.closedCount} closed`,
    );
  }

  latest(): Promise<RadarRunView | null> {
    return this.runs.latest();
  }
}
