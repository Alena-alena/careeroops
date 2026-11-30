import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiError, type AiErrorCode } from './ai-client.js';
import { AiService, type FitEstimate, type FitResult } from './ai.service.js';
import { pool } from './pool.js';
import {
  FitRepository,
  type AssessmentState,
  type Feedback,
  type JobToAssess,
  type StoredAssessment,
} from './fit.repository.js';

// As for reading jobs (extraction.service.ts): errors no job causes stop
// the run, and failures piling up point at the service, not the jobs
const STOPS_THE_RUN: AiErrorCode[] = [
  'ai_not_configured',
  'budget_exceeded',
  'ai_unavailable',
];
const FAILURES_PER_RUN = 3;

export type FitRun = {
  assessed: number;
  failed: number;
  stoppedBy: AiErrorCode | null;
};

// A job's assessment as its page shows it
export type FitView =
  // Not read by the model yet, or no profile facts to judge from
  | { status: 'unavailable'; reason: 'not_extracted' | 'no_facts' }
  | { status: 'none' }
  | { status: 'running' }
  // The last try failed (an AiError code); an older assessment may remain
  | { status: 'error'; error: string; assessment: StoredAssessment | null }
  | { status: 'ready'; assessment: StoredAssessment }
  | {
      status: 'stale';
      assessment: StoredAssessment;
      because: ('profile' | 'job')[];
    };

// How my profile fits each job, judged by the model (M7):
// - new jobs once, automatically, after they are read (refresh, called by
//   ExtractionService), within the budget and ASSESS_MAX_PER_RUN;
// - any job again by hand (assess), after its cost is shown (estimate):
//   an assessment goes stale when my profile or the job changes, and only
//   I decide to pay for a new one.
@Injectable()
export class FitService {
  private readonly logger = new Logger(FitService.name);
  // One automatic run at a time; a later ask joins the one waiting
  private queue: Promise<FitRun | null> = Promise.resolve(null);
  private waiting: Promise<FitRun | null> | null = null;
  // Jobs being assessed now, by either path: a second click, or the
  // automatic run reaching a job I just started, doesn't pay twice
  private readonly running = new Set<number>();
  private readonly concurrency: number;
  private readonly maxPerRun: number;
  private readonly maxAgeDays: number;

  constructor(
    private readonly ai: AiService,
    private readonly repo: FitRepository,
    config: ConfigService<Env, true>,
  ) {
    this.concurrency = config.get('AI_CONCURRENCY', { infer: true });
    this.maxPerRun = config.get('ASSESS_MAX_PER_RUN', { infer: true });
    this.maxAgeDays = config.get('EXTRACT_MAX_AGE_DAYS', { infer: true });
  }

  // Never rejects; resolves to what the run did (null: AI off)
  refresh(): Promise<FitRun | null> {
    if (this.waiting) return this.waiting;
    const next = this.queue.then(() => {
      this.waiting = null;
      return this.run().catch((err: unknown) => {
        this.logger.warn(`Assessing jobs failed: ${String(err)}`);
        return null;
      });
    });
    this.waiting = next;
    this.queue = next;
    return next;
  }

  // What assessing one job would cost, and the month's budget
  async estimate(jobId: number): Promise<FitEstimate> {
    const { job, profile } = await this.input(jobId);
    return this.ai.estimateFit(job, profile);
  }

  // Assess one job now. 409 assessment_running while it is already being
  // assessed; AiError for a refused or failed call
  async assess(jobId: number): Promise<FitResult> {
    const { job, profile } = await this.input(jobId);
    if (this.running.has(jobId)) {
      throw new ConflictException({
        code: 'assessment_running',
        message: `Job ${jobId} is being assessed already`,
      });
    }
    this.running.add(jobId);
    try {
      return await this.ai.assessFit(job, profile);
    } finally {
      this.running.delete(jobId);
    }
  }

  // My feedback on an assessment: agree, or disagree with my own verdict
  // (Ready or Not yet), with an optional comment. 404 for no such
  // assessment; 400 same_verdict for "disagreeing" with the AI's own verdict
  async saveFeedback(
    assessmentId: number,
    input: {
      agree: boolean;
      myVerdict: 'ready' | 'not_yet' | null;
      comment: string | null;
    },
  ): Promise<Feedback> {
    const verdict = await this.repo.verdictOf(assessmentId);
    if (!verdict)
      throw new NotFoundException(`Assessment ${assessmentId} not found`);
    if (!input.agree && input.myVerdict === verdict) {
      throw new BadRequestException({
        code: 'same_verdict',
        message: `The AI said ${verdict} too: that is agreeing`,
      });
    }
    return this.repo.saveFeedback(assessmentId, {
      ...input,
      myVerdict: input.agree ? null : input.myVerdict,
    });
  }

  async deleteFeedback(assessmentId: number): Promise<void> {
    if (!(await this.repo.verdictOf(assessmentId))) {
      throw new NotFoundException(`Assessment ${assessmentId} not found`);
    }
    await this.repo.deleteFeedback(assessmentId);
  }

  async view(jobId: number): Promise<FitView> {
    if (this.running.has(jobId)) return { status: 'running' };
    const state: AssessmentState = await this.repo.state(jobId);
    const { latest } = state;
    if (state.failed) {
      return { status: 'error', error: state.failed, assessment: latest };
    }
    if (latest && state.staleBecause.length) {
      return {
        status: 'stale',
        assessment: latest,
        because: state.staleBecause,
      };
    }
    if (latest) return { status: 'ready', assessment: latest };
    if (!state.extracted)
      return { status: 'unavailable', reason: 'not_extracted' };
    const profile = await this.repo.profile();
    if (!profile.facts.length)
      return { status: 'unavailable', reason: 'no_facts' };
    return { status: 'none' };
  }

  private async input(jobId: number) {
    const [found, profile] = await Promise.all([
      this.repo.job(jobId),
      this.repo.profile(),
    ]);
    if (found === 'missing') {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
    if (found === 'not_extracted') {
      throw new ConflictException({
        code: 'job_not_extracted',
        message: `Job ${jobId} isn't read by the model yet: it is assessed from that reading`,
      });
    }
    if (!profile.facts.length) {
      throw new ConflictException({
        code: 'profile_no_facts',
        message:
          'Add facts to the profile first: an assessment cites them as evidence',
      });
    }
    return { job: found, profile };
  }

  private async run(): Promise<FitRun | null> {
    if (!this.ai.configured || this.maxPerRun === 0) return null;
    const profile = await this.repo.profile();
    const result: FitRun = { assessed: 0, failed: 0, stoppedBy: null };
    // Nothing to cite: an assessment without facts says nothing
    if (!profile.facts.length) return result;
    const jobs = (
      await this.repo.pending(this.maxPerRun, this.maxAgeDays)
    ).filter((j) => !this.running.has(j.id));
    if (!jobs.length) return result;

    let failures = 0;
    await pool(jobs, this.concurrency, async (job: JobToAssess) => {
      if (result.stoppedBy || this.running.has(job.id)) return;
      this.running.add(job.id);
      try {
        await this.ai.assessFit(job, profile);
        result.assessed++;
      } catch (err) {
        if (!(err instanceof AiError)) throw err;
        if (STOPS_THE_RUN.includes(err.code)) {
          result.stoppedBy ??= err.code;
          return;
        }
        result.failed++;
        if (++failures >= FAILURES_PER_RUN) result.stoppedBy ??= err.code;
      } finally {
        this.running.delete(job.id);
      }
    });
    this.logger.log(
      `Assessed ${result.assessed} of ${jobs.length} jobs` +
        (result.failed ? `, ${result.failed} failed` : '') +
        (result.stoppedBy ? `; stopped: ${result.stoppedBy}` : ''),
    );
    return result;
  }
}
