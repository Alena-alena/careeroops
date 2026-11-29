import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import {
  type ExtractJobResponse,
  extractJobResponseSchema,
  llmErrorSchema,
} from './extraction.js';

export type AiErrorCode =
  // No AI_INTERNAL_TOKEN: model tasks are off
  | 'ai_not_configured'
  // This month's calls already cost LLM_MONTHLY_BUDGET_USD
  | 'budget_exceeded'
  | 'ai_timeout'
  // Not reachable, or refused the call (wrong token, 5xx)
  | 'ai_unavailable'
  // Answered outside the contract (src/ai/extraction.ts)
  | 'ai_bad_response'
  // The model's answer failed the schema twice
  | 'llm_invalid_response'
  // The provider behind the AI service failed
  | 'llm_provider_error';

// What a failed call spent, as the AI service reports it: a failed call is
// still paid for, and the budget counts it
export type Spent = {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  attempts: number;
};

const NOTHING: Spent = {
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  attempts: 0,
};

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly spent: Spent = NOTHING,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export type PostingInput = {
  title: string;
  location: string | null;
  text: string;
};

// The AI service's limits on a posting (services/ai extract.py, Posting):
// cut to them here, so a long posting is read in part instead of refused
const LIMITS = { title: 300, location: 1000, text: 40_000 };

// HTTP to the AI service: the token, a timeout, and every answer checked
// against the contract. It knows nothing of the budget or the database;
// AiService does that.
@Injectable()
export class AiClient {
  private readonly url: string;
  private readonly token: string | undefined;
  private readonly timeoutMs: number;

  constructor(config: ConfigService<Env, true>) {
    this.url = config.get('AI_URL', { infer: true }).replace(/\/+$/, '');
    this.token = config.get('AI_INTERNAL_TOKEN', { infer: true });
    this.timeoutMs = config.get('AI_TIMEOUT_MS', { infer: true });
  }

  get configured(): boolean {
    return Boolean(this.token);
  }

  async extractJob(posting: PostingInput): Promise<ExtractJobResponse> {
    const title = posting.title.slice(0, LIMITS.title);
    const body = {
      title,
      location: posting.location?.slice(0, LIMITS.location) ?? null,
      // An empty description still has a title worth reading
      text: (posting.text.trim() || title).slice(0, LIMITS.text),
    };
    const json = await this.post('/v1/extract-job', body);
    const parsed = extractJobResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new AiError(
        'ai_bad_response',
        `extract-job answered outside the contract: ${parsed.error.issues[0]?.message ?? ''}`,
      );
    }
    return parsed.data;
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    if (!this.token) {
      throw new AiError(
        'ai_not_configured',
        'AI_INTERNAL_TOKEN is not set: model tasks are off',
      );
    }
    let res: Response;
    try {
      res = await fetch(`${this.url}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-token': this.token,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw timedOut(err)
        ? new AiError(
            'ai_timeout',
            `The AI service didn't answer in ${this.timeoutMs} ms`,
          )
        : new AiError(
            'ai_unavailable',
            `The AI service is not reachable at ${this.url}: ${String(err)}`,
          );
    }

    let json: unknown;
    try {
      json = await res.json();
    } catch (err) {
      // The timeout also cancels reading the body
      if (timedOut(err)) {
        throw new AiError(
          'ai_timeout',
          `The AI service didn't finish answering in ${this.timeoutMs} ms`,
        );
      }
      json = undefined;
    }

    if (res.ok) return json;
    if (res.status === 502) {
      // A failed model call: typed, with what it spent
      const failed = llmErrorSchema.safeParse(json);
      if (failed.success) {
        const d = failed.data.detail;
        throw new AiError(
          d.code === 'LLM_INVALID_RESPONSE'
            ? 'llm_invalid_response'
            : 'llm_provider_error',
          d.message,
          {
            inputTokens: d.input_tokens,
            outputTokens: d.output_tokens,
            costUsd: d.cost_usd,
            attempts: d.attempts,
          },
        );
      }
    }
    if (res.status === 422) {
      // Our request broke the contract: a bug on this side
      throw new AiError(
        'ai_bad_response',
        `The AI service refused the request (422): ${problems(json)}`,
      );
    }
    throw new AiError(
      'ai_unavailable',
      res.status === 401
        ? 'The AI service refused the token: AI_INTERNAL_TOKEN differs between the API and services/ai'
        : `The AI service answered ${res.status}`,
    );
  }
}

// FastAPI's 422 items without their `input`, which can be the posting
const problems = (json: unknown): string => {
  const detail = (json as { detail?: unknown } | undefined)?.detail;
  if (!Array.isArray(detail)) return 'no details';
  return detail
    .map(
      (d: { loc?: unknown[]; msg?: unknown }) =>
        `${(d.loc ?? []).join('.')}: ${typeof d.msg === 'string' ? d.msg : ''}`,
    )
    .join('; ');
};

const timedOut = (err: unknown) =>
  err instanceof DOMException &&
  (err.name === 'TimeoutError' || err.name === 'AbortError');
