import { z } from 'zod';

// The contract with the AI service (services/ai): what POST /v1/extract-job
// answers. It mirrors JobExtraction and ExtractJobResponse in
// services/ai/src/careeroops_ai/. Both sides check the same example
// (extract-job.example.json) in their tests, so a change on one side
// without the other fails a test, not production.

const ROLE_FAMILIES = [
  'frontend',
  'backend',
  'fullstack',
  'mobile',
  'ai',
  'data',
  'devops',
  'architect',
  'solutions',
  'design',
  'management',
  'other_tech',
  'non_tech',
] as const;

const LEVELS = [
  'junior',
  'mid',
  'senior',
  'staff',
  'principal',
  'lead',
  'unstated',
] as const;

// One required skill, or alternatives any of which will do
const skillGroup = z.array(z.string().min(1)).min(1);

export const jobExtractionSchema = z.strictObject({
  role_family: z.enum(ROLE_FAMILIES),
  // One level, or a range as the title gives it: ["mid", "senior"]
  level: z.array(z.enum(LEVELS)).min(1).max(2),
  work_mode: z.enum(['remote', 'hybrid', 'office', 'unstated']),
  allowed_countries: z.array(z.string()),
  allowed_regions: z.array(z.string()),
  // The same checks as Salary in services/ai schemas.py
  salary: z
    .strictObject({
      min: z.number().nonnegative().nullable(),
      max: z.number().nonnegative().nullable(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      period: z.enum(['year', 'month', 'day', 'hour']),
    })
    .refine((s) => s.min !== null || s.max !== null, {
      error: 'a salary needs min, max or both',
    })
    .refine((s) => s.min === null || s.max === null || s.min <= s.max, {
      error: 'min is above max',
    })
    .nullable(),
  must_have: z.array(skillGroup),
  nice_to_have: z.array(skillGroup),
  summary: z.string().max(400),
});

export type JobExtraction = z.infer<typeof jobExtractionSchema>;

const usage = {
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  cost_usd: z.number().nonnegative(),
  attempts: z.number().int().nonnegative(),
};

// What a call spent: in every answer and in a failed call's error
export const usageSchema = z.object(usage);
export type Usage = z.infer<typeof usageSchema>;

export const extractJobResponseSchema = z.strictObject({
  data: jobExtractionSchema,
  model: z.string().min(1),
  prompt_version: z.string().min(1),
  latency_ms: z.number().int().nonnegative(),
  ...usage,
});

export type ExtractJobResponse = z.infer<typeof extractJobResponseSchema>;

// A failed model call (502): the code, and what it spent before failing
export const llmErrorSchema = z.object({
  detail: z.object({
    code: z.enum(['LLM_INVALID_RESPONSE', 'LLM_PROVIDER_ERROR']),
    message: z.string(),
    ...usage,
  }),
});
