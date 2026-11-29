import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiClient, AiError, type AiErrorCode } from './ai-client.js';
import { AiRepository, type LlmCallRow } from './ai.repository.js';
import type { JobExtraction } from './extraction.js';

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
    if (!this.client.configured) {
      throw new AiError(
        'ai_not_configured',
        'AI_INTERNAL_TOKEN is not set: model tasks are off',
      );
    }
    await this.checkBudget();

    const started = Date.now();
    let result;
    try {
      result = await this.client.extractJob({
        title: job.title,
        location: job.locationRaw,
        text: job.descriptionText ?? '',
      });
    } catch (err) {
      const status = err instanceof AiError ? STATUS[err.code] : null;
      if (err instanceof AiError && status) {
        await this.repo.logCall({
          task: 'extract_job',
          jobId: job.id,
          status,
          inputTokens: err.spent.inputTokens,
          outputTokens: err.spent.outputTokens,
          costUsd: err.spent.costUsd,
          latencyMs: Date.now() - started,
          attempts: err.spent.attempts,
          // What went wrong, never the posting
          error: `${err.code}: ${err.message}`.slice(0, 1000),
        });
      }
      throw err;
    }

    const call: LlmCallRow = {
      task: 'extract_job',
      jobId: job.id,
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
      // The fake provider's placeholder is not a reading of the job: log the
      // call, store nothing
      await this.repo.logCall({
        ...call,
        error: 'fake provider in production: not stored',
      });
      throw new AiError(
        'ai_not_configured',
        'The AI service runs the fake provider: set AI_PROVIDER there',
      );
    }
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
