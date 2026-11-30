import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiClient, AiError, type AiErrorCode } from './ai-client.js';
import { AiRepository, type LlmCallRow } from './ai.repository.js';
import type { CvDraft, JobExtraction, Usage } from './extraction.js';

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
