import {
  ConflictException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Locks, type Duration, type Lock } from '@nestjs/locks';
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

// The catch-up waits this long for the lock: a crashed process leaves it held
// until its ttl (1 min) runs out, and giving up then would skip the day
const CATCH_UP_WAIT: Duration = '90s';

// A run cut short is failed whatever it got through, so the catch-up at the
// next start runs it again. Otherwise: no source failed, some did, or all.
function runStatus(
  { sourcesTotal, sourcesFailed }: RadarSummary,
  interrupted: boolean,
): RadarSummary['status'] {
  if (interrupted) return 'failed';
  if (sourcesFailed === 0) return 'succeeded';
  return sourcesFailed < sourcesTotal ? 'partial' : 'failed';
}

// The radar: every morning it syncs each watched source, one after another.
// A source that fails is recorded (its own ingest_run says why) and the
// others go on: one broken board never stops the radar.
@Injectable()
export class RadarService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RadarService.name);
  // The daily job; null with INGEST_CRON=off
  private job: CronJob | null = null;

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
    this.job = job;

    // The API was down at a scheduled time: run now instead of waiting a day
    const missed = lastScheduledAt(cron, timeZone, new Date());
    const last = await this.runs.lastCompletedStart();
    if (missed && (!last || last < missed)) {
      this.logger.log(`Missed the run of ${missed.toISOString()}: catching up`);
      void this.runInBackground('catch_up', CATCH_UP_WAIT);
    }
  }

  // Starts a run and returns its row right away; the run goes on in the
  // background (a few minutes for dozens of boards). 409 while one runs.
  async start(trigger: RadarTrigger, wait?: Duration): Promise<RadarRunView> {
    const lock = await this.locks.acquire(RADAR_LOCK, { wait });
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
  private async runInBackground(
    trigger: RadarTrigger,
    wait?: Duration,
  ): Promise<void> {
    try {
      await this.start(trigger, wait);
    } catch (err) {
      if (err instanceof ConflictException) {
        this.logger.log(`Skipped the ${trigger} run: one is in progress`);
      } else {
        this.logger.error(`Could not start the ${trigger} run`, err as Error);
      }
    }
  }

  // Sources just added, read now instead of at the next scheduled run: in
  // the background, one after another like the radar, each never synced and
  // not paused. Called again while it works (more were added), it goes
  // round once more at the end. Doesn't take the radar's lock, so Sync all
  // now still works; a source both try at once is synced once (409).
  syncNew(): { started: boolean } {
    if (this.fresh) {
      this.freshAgain = true;
      return { started: false };
    }
    this.fresh = this.syncFresh().finally(() => {
      this.fresh = null;
    });
    return { started: true };
  }

  private fresh: Promise<void> | null = null;
  private freshAgain = false;

  private async syncFresh(): Promise<void> {
    do {
      this.freshAgain = false;
      const fresh = (await this.sources.list()).filter(
        (s) => !s.paused && !s.lastRun,
      );
      for (const source of fresh) {
        try {
          await this.sync.syncSource(source.id, { retry: true });
        } catch (err) {
          // Its run row says why; the next radar run tries it again
          this.logger.warn(
            `First sync of source ${source.id} failed: ${(err as Error).message}`,
          );
        }
      }
    } while (this.freshAgain);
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
    let interrupted = false;
    let done = 0;
    // Progress is for the banner only: a failed write must not stop the run
    const report = () =>
      this.runs
        .progress(run.id, {
          sourcesTotal: summary.sourcesTotal,
          sourcesDone: done,
        })
        .catch((err: Error) =>
          this.logger.warn(`Radar run ${run.id}: progress: ${err.message}`),
        );
    try {
      const watched = (await this.sources.list()).filter((s) => !s.paused);
      summary.sourcesTotal = watched.length;
      await report();
      for (const source of watched) {
        // The app is shutting down, or the lock was lost (another run may
        // hold it now): stop here
        if (lock.signal.aborted) {
          interrupted = true;
          break;
        }
        try {
          const synced = await this.sync.syncSource(source.id, {
            retry: true,
          });
          summary.newCount += synced.newCount;
          summary.closedCount += synced.closedCount;
          done++;
        } catch (err) {
          // Synced by hand right now, paused or deleted meanwhile: skipped,
          // not a failure of the board
          if (err instanceof ConflictException) {
            this.logger.log(
              `Radar run ${run.id}: skipped source ${source.id}: ${err.message}`,
            );
            summary.sourcesTotal--;
            await report();
            continue;
          }
          done++;
          summary.sourcesFailed++;
          this.logger.warn(
            `Radar run ${run.id}: source ${source.id} failed: ${(err as Error).message}`,
          );
        }
        await report();
      }
      summary.status = runStatus(summary, interrupted);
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

  // When the schedule runs next; null with INGEST_CRON=off
  nextAt(): Date | null {
    return this.job?.nextDate().toJSDate() ?? null;
  }
}
