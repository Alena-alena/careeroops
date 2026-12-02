import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiError, type AiErrorCode } from './ai-client.js';
import { AiService, type JobToExtract } from './ai.service.js';
import { MatchingService } from '../matching/matching.service.js';
import { ExtractionsRepository } from './extractions.repository.js';
import { FitService } from './fit.service.js';
import { pool } from './pool.js';

// Errors that can't come from the job: nothing was asked of the model, and
// every next call would fail the same way. The run stops at the first, and
// the job isn't held to account (extractions.repository.ts)
const STOPS_THE_RUN: AiErrorCode[] = [
  'ai_not_configured',
  'budget_exceeded',
  'ai_unavailable',
];

// Every other failure may come from the posting (an answer that fails the
// schema, a refusal, a timeout on a huge text), so it counts against the
// job: a posting that fails every time is left alone after MAX_FAILURES
// instead of costing a call and blocking the queue on every run. This many
// in one run point at the service or the provider instead: the run stops,
// so an outage marks a few jobs per run, not all of them
const FAILURES_PER_RUN = 3;

export type ExtractionRun = {
  extracted: number;
  failed: number;
  // Why it ended before the list did
  stoppedBy: AiErrorCode | null;
};

// Reads new and changed jobs with the model (M6), after a sync and at
// startup: only jobs past the title filter, posted in the last
// EXTRACT_MAX_AGE_DAYS, at most EXTRACT_MAX_PER_RUN per run, AI_CONCURRENCY
// at a time. AiService checks the budget before each call and logs it.
@Injectable()
export class ExtractionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ExtractionService.name);
  // Runs one after another, like MatchingService: two syncs finishing
  // together never read the same job twice
  private queue: Promise<ExtractionRun | null> = Promise.resolve(null);
  // A run queued and not started yet: a later ask joins it, so the radar
  // syncing twenty sources queues one more run, not twenty
  private waiting: Promise<ExtractionRun | null> | null = null;
  private readonly concurrency: number;
  private readonly maxPerRun: number;
  private readonly maxAgeDays: number;

  constructor(
    private readonly ai: AiService,
    private readonly repo: ExtractionsRepository,
    private readonly matching: MatchingService,
    private readonly fit: FitService,
    config: ConfigService<Env, true>,
  ) {
    this.concurrency = config.get('AI_CONCURRENCY', { infer: true });
    this.maxPerRun = config.get('EXTRACT_MAX_PER_RUN', { infer: true });
    this.maxAgeDays = config.get('EXTRACT_MAX_AGE_DAYS', { infer: true });
  }

  // Jobs a crash or a stopped run left unread. In the background, after
  // the fit's own startup refresh: the title filter reads the fit, and a
  // fit still being recounted would hide the job until the next sync
  onApplicationBootstrap(): void {
    void this.matching.refresh().then(() => this.refresh());
  }

  // Never rejects: the sync that asked for it has already succeeded, and
  // the next run catches up. Resolves to what the run did (null: AI off)
  refresh(): Promise<ExtractionRun | null> {
    if (this.waiting) return this.waiting;
    const next = this.queue.then(() => {
      this.waiting = null;
      return this.run().catch((err: unknown) => {
        this.logger.warn(`Extracting jobs failed: ${String(err)}`);
        return null;
      });
    });
    this.waiting = next;
    this.queue = next;
    return next;
  }

  // Reads one job now, on my request (the job page's Read with AI): open
  // jobs only, any age, set aside or not. Throws NotFoundException for no
  // such open job, AiError as the model call fails. Its fit is recounted
  // with the reading; the assessment stays my next click
  async readOne(jobId: number): Promise<void> {
    if (!this.ai.configured) {
      throw new AiError(
        'ai_not_configured',
        'The AI service is not configured',
      );
    }
    const job = await this.repo.one(jobId);
    if (!job) throw new NotFoundException(`No open job ${jobId}`);
    await this.ai.extractJob(job);
    await this.matching.refresh();
  }

  private async run(): Promise<ExtractionRun | null> {
    // Without the AI service there is nothing to do, and nothing to log
    if (!this.ai.configured) return null;
    try {
      return await this.read();
    } finally {
      // New readings are assessed next (M7), and so are jobs a stopped run
      // left unassessed: in the background, the same queue whatever the
      // outcome here
      void this.fit.refresh();
    }
  }

  private async read(): Promise<ExtractionRun> {
    const jobs = await this.repo.stale(this.maxPerRun, this.maxAgeDays);
    const result: ExtractionRun = { extracted: 0, failed: 0, stoppedBy: null };
    if (!jobs.length) return result;

    try {
      await this.readAll(jobs, result);
    } finally {
      // The fit reads the new readings (location, work format, pay), even
      // when the run broke off after some
      if (result.extracted) await this.matching.refresh();
    }
    this.logger.log(
      `Extracted ${result.extracted} of ${jobs.length} jobs` +
        (result.failed ? `, ${result.failed} failed` : '') +
        (result.stoppedBy ? `; stopped: ${result.stoppedBy}` : ''),
    );
    return result;
  }

  private async readAll(
    jobs: JobToExtract[],
    result: ExtractionRun,
  ): Promise<void> {
    let failures = 0;
    await pool(jobs, this.concurrency, async (job) => {
      if (result.stoppedBy) return;
      try {
        await this.ai.extractJob(job);
        result.extracted++;
      } catch (err) {
        if (!(err instanceof AiError)) throw err;
        if (STOPS_THE_RUN.includes(err.code)) {
          result.stoppedBy ??= err.code;
          return;
        }
        // This one wasn't read: logged by AiService, counted towards
        // MAX_FAILURES, and the run goes on unless failures pile up
        result.failed++;
        if (++failures >= FAILURES_PER_RUN) result.stoppedBy ??= err.code;
      }
    });
  }
}
