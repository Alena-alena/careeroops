import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import {
  type AssessFitResponse,
  assessFitResponseSchema,
  cvErrorSchema,
  type ExtractJobResponse,
  extractJobResponseSchema,
  type JobExtraction,
  llmErrorSchema,
  type ParseCvResponse,
  parseCvResponseSchema,
  type TailorResumeResponse,
  tailorResumeResponseSchema,
  type LetterPart,
  type WriteLetterResponse,
  writeLetterResponseSchema,
  type Usage,
  usageSchema,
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
  | 'llm_provider_error'
  // The CV can't be read (a scan, a password, too long, broken): `reason`
  // holds the AI service's code. Nothing was spent
  | 'cv_unreadable';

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
    // The AI service's own code, where it says more (CV_NO_TEXT…)
    readonly reason?: string,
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

export type FitInput = {
  title: string;
  company: string | null;
  extraction: JobExtraction;
  // about: a role's project, as I describe it (older callers send none)
  facts: {
    id: number;
    kind: string;
    text: string;
    about?: string;
    skills: string[];
  }[];
  skills: { name: string; level: string }[];
  targetRoles: { title: string; level: string | null }[];
  dryRun: boolean;
};

// The AI service's limits on assess-fit (services/ai fit.py): the profile
// page keeps facts and roles inside them already; cut here all the same
const FIT_LIMITS = { title: 200, factText: 2_000, about: 1_000, roleLevel: 40 };

// What assess-fit and tailor-resume both get: the job as read and my
// profile, cut to the service's limits; never my name or contact
const fitBody = (input: FitInput, promptVersion?: string) => ({
  title: cut(input.title, FIT_LIMITS.title),
  company: input.company == null ? null : cut(input.company, FIT_LIMITS.title),
  extraction: input.extraction,
  facts: input.facts.map((f) => ({
    id: f.id,
    kind: f.kind,
    text: cut(f.text, FIT_LIMITS.factText),
    about: cut(f.about ?? '', FIT_LIMITS.about),
    skills: f.skills,
  })),
  skills: input.skills,
  target_roles: input.targetRoles.map((r) => ({
    title: cut(r.title, FIT_LIMITS.title),
    level: r.level ? cut(r.level, FIT_LIMITS.roleLevel) : null,
  })),
  dry_run: input.dryRun,
  ...(promptVersion ? { prompt_version: promptVersion } : {}),
});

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

  // `promptVersion`: another prompt than the service's current one; only
  // the eval passes it, to compare versions on the same postings
  async extractJob(
    posting: PostingInput,
    promptVersion?: string,
  ): Promise<ExtractJobResponse> {
    const title = cut(posting.title, LIMITS.title);
    const body = {
      title,
      location:
        posting.location == null
          ? null
          : cut(posting.location, LIMITS.location),
      // An empty description still has a title worth reading
      text: cut(posting.text.trim() || title, LIMITS.text),
      ...(promptVersion ? { prompt_version: promptVersion } : {}),
    };
    const json = await this.post('/v1/extract-job', body);
    const parsed = extractJobResponseSchema.safeParse(json);
    if (!parsed.success) {
      // The model ran and was paid for: keep what the answer says it spent
      const spent = usageSchema.safeParse(json);
      const issue = parsed.error.issues[0];
      throw new AiError(
        'ai_bad_response',
        `extract-job answered outside the contract: ${issue ? `${issue.path.join('.')}: ${issue.message}` : ''}`,
        spent.success ? toSpent(spent.data) : undefined,
      );
    }
    return parsed.data;
  }

  // A CV read into a draft for the profile, or with dryRun only what that
  // would cost. The file goes as base64, with what the profile already has
  async parseCv(input: {
    pdf: Buffer;
    existingFacts: { id: number; kind: string; text: string }[];
    existingSkills: string[];
    existingRoles: string[];
    dryRun: boolean;
  }): Promise<ParseCvResponse> {
    const json = await this.post('/v1/parse-cv', {
      pdf_base64: input.pdf.toString('base64'),
      existing_facts: input.existingFacts,
      existing_skills: input.existingSkills,
      existing_roles: input.existingRoles,
      dry_run: input.dryRun,
    });
    const parsed = parseCvResponseSchema.safeParse(json);
    if (!parsed.success) {
      const spent = usageSchema.safeParse(json);
      const issue = parsed.error.issues[0];
      throw new AiError(
        'ai_bad_response',
        `parse-cv answered outside the contract: ${issue ? `${issue.path.join('.')}: ${issue.message}` : ''}`,
        spent.success ? toSpent(spent.data) : undefined,
      );
    }
    return parsed.data;
  }

  // A resume for one job from my facts (S2), or with dryRun only what that
  // would cost. The same input as assess-fit: the job as read, my facts,
  // skills and target roles; never my name or contact (decision 012)
  // The posting as published goes too (prompt v4): its responsibilities
  // are what the reading leaves out
  async tailorResume(
    input: FitInput,
    promptVersion?: string,
    posting?: string | null,
  ): Promise<TailorResumeResponse> {
    const json = await this.post('/v1/tailor-resume', {
      ...fitBody(input, promptVersion),
      // The service reads its first 8,000 characters; it takes at most 20,000
      posting: posting ? cut(posting, 20_000) : null,
    });
    const parsed = tailorResumeResponseSchema.safeParse(json);
    if (!parsed.success) {
      const spent = usageSchema.safeParse(json);
      const issue = parsed.error.issues[0];
      throw new AiError(
        'ai_bad_response',
        `tailor-resume answered outside the contract: ${issue ? `${issue.path.join('.')}: ${issue.message}` : ''}`,
        spent.success ? toSpent(spent.data) : undefined,
      );
    }
    return parsed.data;
  }

  // The texts asked for (a cover letter, an experience summary or both)
  // for one job from my facts, or with dryRun only what that would cost.
  // The same input as tailor-resume, and the posting as published
  async writeLetter(
    input: FitInput,
    letter: { parts: LetterPart[]; posting: string | null },
    promptVersion?: string,
  ): Promise<WriteLetterResponse> {
    const json = await this.post('/v1/write-letter', {
      ...fitBody(input, promptVersion),
      parts: letter.parts,
      // The service reads its first 8,000 characters; it takes at most 20,000
      posting: letter.posting ? cut(letter.posting, 20_000) : null,
    });
    const parsed = writeLetterResponseSchema.safeParse(json);
    if (!parsed.success) {
      const spent = usageSchema.safeParse(json);
      const issue = parsed.error.issues[0];
      throw new AiError(
        'ai_bad_response',
        `write-letter answered outside the contract: ${issue ? `${issue.path.join('.')}: ${issue.message}` : ''}`,
        spent.success ? toSpent(spent.data) : undefined,
      );
    }
    return parsed.data;
  }

  // How my confirmed profile fits one job, or with dryRun only what that
  // would cost. The job goes as the model already read it (its extraction).
  // `promptVersion`: another prompt than the service's current one; only
  // the fit eval passes it, to compare versions on the jobs I rated
  async assessFit(
    input: FitInput,
    promptVersion?: string,
  ): Promise<AssessFitResponse> {
    const json = await this.post(
      '/v1/assess-fit',
      fitBody(input, promptVersion),
    );
    const parsed = assessFitResponseSchema.safeParse(json);
    if (!parsed.success) {
      const spent = usageSchema.safeParse(json);
      const issue = parsed.error.issues[0];
      throw new AiError(
        'ai_bad_response',
        `assess-fit answered outside the contract: ${issue ? `${issue.path.join('.')}: ${issue.message}` : ''}`,
        spent.success ? toSpent(spent.data) : undefined,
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
          toSpent(d),
        );
      }
    }
    if (res.status === 422) {
      // A CV the service couldn't read: the file's fault, nothing spent
      const cv = cvErrorSchema.safeParse(json);
      if (cv.success) {
        throw new AiError(
          'cv_unreadable',
          cv.data.detail.message,
          undefined,
          cv.data.detail.code,
        );
      }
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

const toSpent = (u: Usage): Spent => ({
  inputTokens: u.input_tokens,
  outputTokens: u.output_tokens,
  costUsd: u.cost_usd,
  attempts: u.attempts,
});

// A posting cut to `max` UTF-16 units, without half an emoji at the end:
// a lone surrogate can't be encoded for the provider
const cut = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
};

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
