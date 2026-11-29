import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiError, type AiErrorCode } from './ai-client.js';
import { AiService } from './ai.service.js';
import { ExtractionsRepository } from './extractions.repository.js';

// Errors that say nothing about the job: every next call would fail the
// same way, so the run stops instead of spending or waiting on each job.
// Not counted against the job either (extractions.repository.ts)
const STOPS_THE_RUN: AiErrorCode[] = [
  'ai_not_configured',
  'budget_exceeded',
  'ai_unavailable',
  'llm_provider_error',
  'ai_bad_response',
];

// A timeout counts against the job (one huge posting must not stop every
// run), but this many in one run point at the service: the run stops
const TIMEOUTS_PER_RUN = 3;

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
    config: ConfigService<Env, true>,
  ) {
    this.concurrency = config.get('AI_CONCURRENCY', { infer: true });
    this.maxPerRun = config.get('EXTRACT_MAX_PER_RUN', { infer: true });
    this.maxAgeDays = config.get('EXTRACT_MAX_AGE_DAYS', { infer: true });
  }

  // Jobs a crash or a stopped run left unread. In the background
  onApplicationBootstrap(): void {
    void this.refresh();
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

  private async run(): Promise<ExtractionRun | null> {
    // Without the AI service there is nothing to do, and nothing to log
    if (!this.ai.configured) return null;
    const jobs = await this.repo.stale(this.maxPerRun, this.maxAgeDays);
    const result: ExtractionRun = { extracted: 0, failed: 0, stoppedBy: null };
    if (!jobs.length) return result;
    let timeouts = 0;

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
        // The model couldn't read this one: logged by AiService, counted
        // towards MAX_FAILURES, and the run goes on
        result.failed++;
        if (err.code === 'ai_timeout' && ++timeouts >= TIMEOUTS_PER_RUN) {
          result.stoppedBy ??= err.code;
        }
      }
    });

    this.logger.log(
      `Extracted ${result.extracted} of ${jobs.length} jobs` +
        (result.failed ? `, ${result.failed} failed` : '') +
        (result.stoppedBy ? `; stopped: ${result.stoppedBy}` : ''),
    );
    return result;
  }
}

// Runs `work` over `items`, at most `size` at a time. A thrown error
// rejects after the ones in flight settle; no new item starts after it
export async function pool<T>(
  items: T[],
  size: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failure: { err: unknown } | null = null;
  const worker = async () => {
    while (!failure && next < items.length) {
      const item = items[next++];
      try {
        await work(item);
      } catch (err) {
        failure ??= { err };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, worker),
  );
  if (failure) throw (failure as { err: unknown }).err;
}
