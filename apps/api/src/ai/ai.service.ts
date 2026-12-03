import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiClient, AiError, type AiErrorCode } from './ai-client.js';
import { AiRepository, type LlmCallRow } from './ai.repository.js';
import {
  FitRepository,
  type JobToAssess,
  type ProfileForFit,
} from './fit.repository.js';
import type {
  CvDraft,
  FitAssessment,
  JobExtraction,
  Letter,
  LetterPart,
  TailoredResume,
  Usage,
} from './extraction.js';

export type JobToExtract = {
  id: number;
  title: string;
  locationRaw: string | null;
  descriptionText: string | null;
  contentHash: string;
};

// How a failed call is logged; null: refused before calling, nothing spent
const STATUS: Record<AiErrorCode, LlmCallRow['status'] | null> = {
  ai_not_configured: null,
  budget_exceeded: null,
  ai_timeout: 'timeout',
  ai_unavailable: 'unavailable',
  ai_bad_response: 'bad_response',
  llm_invalid_response: 'invalid_response',
  llm_provider_error: 'provider_error',
  // The file couldn't be read: no model call
  cv_unreadable: null,
};

export type CvInput = {
  pdf: Buffer;
  existingFacts: { id: number; kind: string; text: string }[];
  existingSkills: string[];
  existingRoles: string[];
};

export type AiTask =
  'extract_job' | 'assess_fit' | 'tailor_resume' | 'write_letter';

// Before a task's first call: about what one costs (1 Dec 2026, gpt-6-luna)
const FALLBACK_USD: Record<AiTask, number> = {
  extract_job: 0.0005,
  assess_fit: 0.0015,
  tailor_resume: 0.002,
  write_letter: 0.001,
};

// Which texts to write, and the posting they are about
export type LetterAsk = { parts: LetterPart[]; posting: string | null };

export type FitEstimate = {
  estimatedCostUsd: number;
  spentThisMonthUsd: number;
  budgetUsd: number;
};

export type FitResult = {
  // Null when the job changed or went during the call: nothing stored
  assessmentId: number | null;
  assessment: FitAssessment;
  coverage: number | null;
  costUsd: number;
};

export type CvEstimate = {
  // An upper estimate: the call usually costs less
  estimatedCostUsd: number;
  pages: number;
  spentThisMonthUsd: number;
  budgetUsd: number;
};

// Every model task goes through here: the budget first, then the call,
// then the call log, paid or failed, and the result stored.
@Injectable()
export class AiService {
  private readonly budgetUsd: number;
  private readonly production: boolean;

  constructor(
    private readonly client: AiClient,
    private readonly repo: AiRepository,
    private readonly fits: FitRepository,
    config: ConfigService<Env, true>,
  ) {
    this.budgetUsd = config.get('LLM_MONTHLY_BUDGET_USD', { infer: true });
    this.production = config.get('NODE_ENV', { infer: true }) === 'production';
  }

  // False without AI_INTERNAL_TOKEN: every task would fail, so batches skip
  get configured(): boolean {
    return this.client.configured;
  }

  // Read one job with the model and store what it read. Throws AiError.
  async extractJob(job: JobToExtract): Promise<JobExtraction> {
    const { result, call } = await this.run('extract_job', job.id, () =>
      this.client.extractJob({
        title: job.title,
        location: job.locationRaw,
        text: job.descriptionText ?? '',
      }),
    );
    try {
      await this.repo.saveExtraction(call, {
        jobId: job.id,
        contentHash: job.contentHash,
        model: result.model,
        promptVersion: result.prompt_version,
        data: result.data,
      });
    } catch (err) {
      // The transaction took the call's row with it, but the call was paid
      // for: log it alone, so the budget still counts it
      await this.repo.logCall({
        ...call,
        error: `not stored: ${String(err)}`.slice(0, 1000),
      });
      throw err;
    }
    return result.data;
  }

  // What reading a CV would cost, and where the month's budget stands. No
  // model call, nothing spent, nothing logged. Throws AiError (cv_unreadable
  // for a file the service can't read).
  async estimateCv(input: CvInput): Promise<CvEstimate> {
    this.requireConfigured();
    const answer = await this.client.parseCv({ ...input, dryRun: true });
    return {
      estimatedCostUsd: answer.estimated_cost_usd,
      pages: answer.pages,
      spentThisMonthUsd: await this.repo.spentThisMonth(),
      budgetUsd: this.budgetUsd,
    };
  }

  // Read a CV into a draft, the call logged before it returns: the caller
  // stores the draft with the call's id. Throws AiError.
  async parseCv(
    input: CvInput,
  ): Promise<{ draft: CvDraft; callId: number; costUsd: number }> {
    const { result, call } = await this.run('parse_cv', null, async () => {
      const answer = await this.client.parseCv({ ...input, dryRun: false });
      if (!answer.draft) {
        throw new AiError(
          'ai_bad_response',
          'parse-cv answered without a draft',
          {
            inputTokens: answer.input_tokens,
            outputTokens: answer.output_tokens,
            costUsd: answer.cost_usd,
            attempts: answer.attempts,
          },
        );
      }
      return { ...answer, draft: answer.draft };
    });
    const callId = await this.repo.logCall(call);
    return { draft: result.draft, callId, costUsd: result.cost_usd };
  }

  // What a few calls would cost when the AI service can't price them yet:
  // a job not read has nothing to price an assessment or a resume from, so
  // the reading and the call after it are priced by the mean of past calls,
  // half again for headroom (at most). Nothing spent. Throws AiError.
  async estimateFromHistory(tasks: AiTask[]): Promise<FitEstimate> {
    this.requireConfigured();
    const costs = await Promise.all(
      tasks.map(
        async (t) => (await this.repo.averageCost(t)) ?? FALLBACK_USD[t],
      ),
    );
    return {
      estimatedCostUsd: costs.reduce((sum, c) => sum + c, 0) * 1.5,
      ...(await this.budget()),
    };
  }

  // What assessing a job would cost, and where the budget stands. No model
  // call, nothing spent, nothing logged. Throws AiError.
  async estimateFit(
    job: JobToAssess,
    profile: ProfileForFit,
  ): Promise<FitEstimate> {
    this.requireConfigured();
    const answer = await this.client.assessFit(fitInput(job, profile, true));
    return {
      estimatedCostUsd: answer.estimated_cost_usd,
      ...(await this.budget()),
    };
  }

  // Judge how my profile fits a job and store it with its call. Every fact
  // the answer cites must be one we sent: the AI service checks that, and
  // so does this side, since a citation is the only evidence behind a
  // "met". An answer citing anything else is refused and logged as a bad
  // response, its cost counted. Throws AiError.
  async assessFit(
    job: JobToAssess,
    profile: ProfileForFit,
  ): Promise<FitResult> {
    const sent = new Set(profile.facts.map((f) => f.id));
    const { result, call } = await this.run('assess_fit', job.id, async () => {
      const answer = await this.client.assessFit(fitInput(job, profile, false));
      const spent = {
        inputTokens: answer.input_tokens,
        outputTokens: answer.output_tokens,
        costUsd: answer.cost_usd,
        attempts: answer.attempts,
      };
      if (!answer.assessment) {
        throw new AiError(
          'ai_bad_response',
          'assess-fit answered without an assessment',
          spent,
        );
      }
      const unknown = answer.assessment.requirements
        .flatMap((r) => r.fact_ids)
        .filter((id) => !sent.has(id));
      if (unknown.length) {
        throw new AiError(
          'ai_bad_response',
          `assess-fit cited facts the profile doesn't have: ${[...new Set(unknown)].join(', ')}`,
          spent,
        );
      }
      return { ...answer, assessment: answer.assessment };
    });
    let assessmentId: number | null;
    try {
      assessmentId = await this.fits.save(call, job, profile.version, {
        assessment: result.assessment,
        coverage: result.coverage,
        model: result.model,
        promptVersion: result.prompt_version,
      });
    } catch (err) {
      await this.repo.logCall({
        ...call,
        error: `not stored: ${String(err)}`.slice(0, 1000),
      });
      throw err;
    }
    return {
      assessmentId,
      assessment: result.assessment,
      coverage: result.coverage,
      costUsd: result.cost_usd,
    };
  }

  // What tailoring a resume would cost, and where the budget stands. No
  // model call, nothing spent, nothing logged. Throws AiError.
  async estimateResume(
    job: JobToAssess,
    profile: ProfileForFit,
    posting: string | null = null,
  ): Promise<FitEstimate> {
    this.requireConfigured();
    const answer = await this.client.tailorResume(
      fitInput(job, profile, true),
      undefined,
      posting,
    );
    return {
      estimatedCostUsd: answer.estimated_cost_usd,
      ...(await this.budget()),
    };
  }

  // A resume for the job (S2). The AI service checks every cited fact, and
  // so does this side: a resume goes out in my name, so a line citing a
  // fact I don't have is refused and logged as a bad response, its cost
  // counted. Answers the resume with its call row, which ResumeService
  // stores together with the resume. Throws AiError.
  async tailorResume(
    job: JobToAssess,
    profile: ProfileForFit,
    posting: string | null = null,
  ): Promise<{
    resume: TailoredResume;
    call: LlmCallRow;
    model: string;
    promptVersion: string;
    costUsd: number;
  }> {
    const sent = new Set(profile.facts.map((f) => f.id));
    const { result, call } = await this.run(
      'tailor_resume',
      job.id,
      async () => {
        const answer = await this.client.tailorResume(
          fitInput(job, profile, false),
          undefined,
          posting,
        );
        const spent = {
          inputTokens: answer.input_tokens,
          outputTokens: answer.output_tokens,
          costUsd: answer.cost_usd,
          attempts: answer.attempts,
        };
        if (!answer.resume) {
          throw new AiError(
            'ai_bad_response',
            'tailor-resume answered without a resume',
            spent,
          );
        }
        const r = answer.resume;
        const cited = [
          ...(r.coverage ?? []).flatMap((c) => c.fact_ids),
          ...r.summary.fact_ids,
          ...r.experience.flatMap((e) => [
            e.role_fact_id,
            ...e.bullets.flatMap((b) => b.fact_ids),
          ]),
        ];
        const unknown = [...new Set(cited.filter((id) => !sent.has(id)))];
        if (unknown.length) {
          throw new AiError(
            'ai_bad_response',
            `tailor-resume cited facts the profile doesn't have: ${unknown.join(', ')}`,
            spent,
          );
        }
        return { ...answer, resume: r };
      },
    );
    return {
      resume: result.resume,
      call,
      model: result.model,
      promptVersion: result.prompt_version,
      costUsd: result.cost_usd,
    };
  }

  // What writing a cover letter would cost, and where the budget stands. No
  // model call, nothing spent, nothing logged. Throws AiError.
  async estimateLetter(
    job: JobToAssess,
    profile: ProfileForFit,
    letter: LetterAsk,
  ): Promise<FitEstimate> {
    this.requireConfigured();
    const answer = await this.client.writeLetter(
      fitInput(job, profile, true),
      letter,
    );
    return {
      estimatedCostUsd: answer.estimated_cost_usd,
      ...(await this.budget()),
    };
  }

  // A cover letter and an experience summary for the job, checked as a
  // resume is: a text citing a fact I don't have is refused and logged as a
  // bad response, its cost counted. Answers the letter with its call row,
  // which LetterService stores together with it. Throws AiError.
  async writeLetter(
    job: JobToAssess,
    profile: ProfileForFit,
    ask: LetterAsk,
  ): Promise<{ letter: Letter; call: LlmCallRow }> {
    const sent = new Set(profile.facts.map((f) => f.id));
    const { result, call } = await this.run(
      'write_letter',
      job.id,
      async () => {
        const answer = await this.client.writeLetter(
          fitInput(job, profile, false),
          ask,
        );
        const spent = {
          inputTokens: answer.input_tokens,
          outputTokens: answer.output_tokens,
          costUsd: answer.cost_usd,
          attempts: answer.attempts,
        };
        if (!answer.letter) {
          throw new AiError(
            'ai_bad_response',
            'write-letter answered without a letter',
            spent,
          );
        }
        const l = answer.letter;
        const missing = ask.parts.filter((p) => !l[p]);
        if (missing.length) {
          throw new AiError(
            'ai_bad_response',
            `write-letter left out ${missing.join(', ')}`,
            spent,
          );
        }
        const cited = [
          ...(l.cover_letter?.fact_ids ?? []),
          ...(l.experience_summary?.fact_ids ?? []),
        ];
        const unknown = [...new Set(cited.filter((id) => !sent.has(id)))];
        if (unknown.length) {
          throw new AiError(
            'ai_bad_response',
            `write-letter cited facts the profile doesn't have: ${unknown.join(', ')}`,
            spent,
          );
        }
        return { ...answer, letter: l };
      },
    );
    return { letter: result.letter, call };
  }

  // The month's spending and the cap, for a page to show next to a cost
  async budget(): Promise<{ spentThisMonthUsd: number; budgetUsd: number }> {
    return {
      spentThisMonthUsd: await this.repo.spentThisMonth(),
      budgetUsd: this.budgetUsd,
    };
  }

  // Every model task: configured, under the budget, the call made, a failed
  // call logged with what it spent. Answers the result and the call's row,
  // which the task stores with its result (or alone). The fake provider's
  // placeholder is refused in production, logged but never stored.
  private async run<
    T extends Usage & {
      model: string;
      prompt_version: string;
      latency_ms: number;
    },
  >(
    task: string,
    jobId: number | null,
    callModel: () => Promise<T>,
  ): Promise<{ result: T; call: LlmCallRow }> {
    this.requireConfigured();
    await this.checkBudget();
    const started = Date.now();
    let result: T;
    try {
      result = await callModel();
    } catch (err) {
      const status = err instanceof AiError ? STATUS[err.code] : null;
      if (err instanceof AiError && status) {
        await this.repo.logCall({
          task,
          jobId,
          status,
          inputTokens: err.spent.inputTokens,
          outputTokens: err.spent.outputTokens,
          costUsd: err.spent.costUsd,
          latencyMs: Date.now() - started,
          attempts: err.spent.attempts,
          // What went wrong, never the posting or the CV
          error: `${err.code}: ${err.message}`.slice(0, 1000),
        });
      }
      throw err;
    }
    const call: LlmCallRow = {
      task,
      jobId,
      model: result.model,
      promptVersion: result.prompt_version,
      status: 'ok',
      inputTokens: result.input_tokens,
      outputTokens: result.output_tokens,
      costUsd: result.cost_usd,
      latencyMs: result.latency_ms,
      attempts: result.attempts,
    };
    if (result.model === 'fake' && this.production) {
      await this.repo.logCall({
        ...call,
        error: 'fake provider in production: not stored',
      });
      throw new AiError(
        'ai_not_configured',
        'The AI service runs the fake provider: set AI_PROVIDER there',
      );
    }
    return { result, call };
  }

  private requireConfigured(): void {
    if (!this.client.configured) {
      throw new AiError(
        'ai_not_configured',
        'AI_INTERNAL_TOKEN is not set: model tasks are off',
      );
    }
  }

  // The cap is checked before each call against what is already logged.
  // Calls running at the same time all pass the same check, so a batch can
  // go over by its calls in flight: cents at extraction prices
  private async checkBudget(): Promise<void> {
    const spent = await this.repo.spentThisMonth();
    if (spent >= this.budgetUsd) {
      throw new AiError(
        'budget_exceeded',
        `Model calls cost $${spent.toFixed(2)} this month, the budget is $${this.budgetUsd.toFixed(2)}`,
      );
    }
  }
}

const fitInput = (
  job: JobToAssess,
  profile: ProfileForFit,
  dryRun: boolean,
) => ({
  title: job.title,
  company: job.company,
  extraction: job.extraction,
  facts: profile.facts,
  skills: profile.skills,
  targetRoles: profile.targetRoles,
  dryRun,
});
