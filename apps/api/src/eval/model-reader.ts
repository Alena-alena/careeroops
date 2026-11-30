import type { ConfigService } from '@nestjs/config';
import { AiClient, AiError } from '../ai/ai-client.js';
import type { ExtractJobResponse, JobExtraction } from '../ai/extraction.js';
import type { Env } from '../config/env.js';
import { pool } from '../ai/pool.js';
import { countriesIn, type Reading } from './baseline.js';
import type { LabelledJob } from './metrics.js';

// The model's reading in the shape the metrics compare (the baseline's):
// a level range as "mid|senior", every country the places allow, and the
// must-haves as found skills, every alternative of a group counted as
// found (the metrics count any alternative of a label entry as right)
export function toReading(data: JobExtraction): Reading {
  return {
    role: data.role_family,
    level: data.level.join('|') as Reading['level'],
    workMode: data.work_mode,
    where: countriesIn(
      [...data.allowed_countries, ...data.allowed_regions].join(', '),
    ),
    mustHave: data.must_have.flat(),
  };
}

// A posting the model failed to read: wrong on every field, so a failure
// costs accuracy instead of leaving the set. Values no label can hold (a
// real one like non_tech or unstated would match some labels); `where`
// empty only matches a "Not stated" label, which a failed read can't know
export const UNREAD: Reading = {
  role: '' as Reading['role'],
  level: '' as Reading['level'],
  workMode: '' as Reading['workMode'],
  where: ['(unread)'],
  mustHave: [],
};

export type ModelRun = {
  readings: Map<number, Reading>;
  answers: Map<number, ExtractJobResponse>;
  failures: { id: number; code: string; message: string }[];
  model: string | null;
  promptVersion: string | null;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number[];
};

// Reads every labelled posting through the AI service, as the API does
// (POST /v1/extract-job with the internal token), a few at a time. Costs
// real money with AI_PROVIDER=openai: about a cent for 20 postings. The
// calls don't go through AiService, so they aren't in llm_calls: the run
// file records their cost
export async function readWithModel(
  jobs: LabelledJob[],
  env: Pick<Env, 'AI_URL' | 'AI_INTERNAL_TOKEN' | 'AI_TIMEOUT_MS'>,
  concurrency = 4,
  // Another prompt than the AI service's current one (extract_job/v1)
  promptVersion?: string,
): Promise<ModelRun> {
  const client = new AiClient({
    get: (key: keyof Env) => env[key as keyof typeof env],
  } as unknown as ConfigService<Env, true>);
  const run: ModelRun = {
    readings: new Map(),
    answers: new Map(),
    failures: [],
    model: null,
    promptVersion: null,
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: [],
  };
  await pool(jobs, concurrency, async (job) => {
    try {
      const answer = await client.extractJob(
        { title: job.title, location: job.location, text: job.text },
        promptVersion,
      );
      run.answers.set(job.id, answer);
      run.readings.set(job.id, toReading(answer.data));
      run.model = answer.model;
      run.promptVersion = answer.prompt_version;
      run.costUsd += answer.cost_usd;
      run.inputTokens += answer.input_tokens;
      run.outputTokens += answer.output_tokens;
      run.latencyMs.push(answer.latency_ms);
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      // Not configured or unreachable: no point reading the rest
      if (err.code === 'ai_not_configured' || err.code === 'ai_unavailable') {
        throw err;
      }
      run.failures.push({ id: job.id, code: err.code, message: err.message });
      run.costUsd += err.spent.costUsd;
      run.inputTokens += err.spent.inputTokens;
      run.outputTokens += err.spent.outputTokens;
    }
  });
  return run;
}
