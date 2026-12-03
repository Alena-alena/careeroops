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

// POST /v1/parse-cv (M7): a draft for my profile out of a CV. Mirrors
// CvDraft and ParseCvResponse in services/ai/src/careeroops_ai/cv.py; both
// sides check parse-cv.example.json.
export const FACT_KINDS = [
  'role',
  'project',
  'achievement',
  'education',
  'certification',
  'language',
] as const;
export const SKILL_LEVELS = ['strong', 'some', 'learning'] as const;
// The profile's own spelling, the en dash included
export const ROLE_LEVELS = [
  'Junior',
  'Mid',
  'Mid – Senior',
  'Senior',
  'Staff+',
] as const;

export const draftFactSchema = z.strictObject({
  kind: z.enum(FACT_KINDS),
  text: z.string().min(1).max(600),
  skills: z.array(z.string().min(1).max(60)).max(12),
});
export const draftSkillSchema = z.strictObject({
  name: z.string().min(1).max(60),
  level: z.enum(SKILL_LEVELS),
  evidence: z.string().max(200),
});
export const draftRoleSchema = z.strictObject({
  title: z.string().min(1).max(80),
  level: z.enum(ROLE_LEVELS),
  reason: z.string().max(200),
});
export const cvDraftSchema = z.strictObject({
  facts: z.array(draftFactSchema).max(60),
  skills: z.array(draftSkillSchema).max(60),
  roles: z.array(draftRoleSchema).max(5),
});
export type CvDraft = z.infer<typeof cvDraftSchema>;
export type DraftFact = z.infer<typeof draftFactSchema>;
export type DraftSkill = z.infer<typeof draftSkillSchema>;
export type DraftRole = z.infer<typeof draftRoleSchema>;

export const parseCvResponseSchema = z.strictObject({
  // Null on a dry run
  draft: cvDraftSchema.nullable(),
  model: z.string().min(1),
  prompt_version: z.string().min(1),
  pages: z.number().int().nonnegative(),
  characters: z.number().int().nonnegative(),
  estimated_cost_usd: z.number().nonnegative(),
  latency_ms: z.number().int().nonnegative(),
  ...usage,
});
export type ParseCvResponse = z.infer<typeof parseCvResponseSchema>;

// A CV the AI service couldn't read (422): no model call, nothing spent
export const cvErrorSchema = z.object({
  detail: z.object({
    code: z.enum([
      'CV_NO_TEXT',
      'CV_ENCRYPTED',
      'CV_TOO_LONG',
      'CV_UNREADABLE',
    ]),
    message: z.string(),
  }),
});

// POST /v1/assess-fit (M7): how my confirmed profile fits one job. Mirrors
// FitAssessment and AssessFitResponse in services/ai/src/careeroops_ai/fit.py;
// both sides check assess-fit.example.json.
export const FIT_VERDICTS = ['ready', 'stretch', 'not_yet'] as const;
export type FitVerdict = (typeof FIT_VERDICTS)[number];

export const requirementSchema = z.strictObject({
  requirement: z.string().min(1).max(200),
  importance: z.enum(['must', 'nice']),
  status: z.enum(['met', 'partial', 'missing']),
  // The profile facts that show it; the AI service checks they are ones
  // it was sent, and AiService checks again
  fact_ids: z.array(z.number().int()).max(8),
  note: z.string().max(300),
});
export type Requirement = z.infer<typeof requirementSchema>;

export const fitAssessmentSchema = z.strictObject({
  verdict: z.enum(FIT_VERDICTS),
  summary: z.string().min(1).max(500),
  requirements: z.array(requirementSchema).max(50),
});
export type FitAssessment = z.infer<typeof fitAssessmentSchema>;

export const assessFitResponseSchema = z.strictObject({
  // Null on a dry run
  assessment: fitAssessmentSchema.nullable(),
  // Must-haves covered, 0–1, counted by the service from the list; null
  // when the job lists none (and on a dry run)
  coverage: z.number().min(0).max(1).nullable(),
  model: z.string().min(1),
  prompt_version: z.string().min(1),
  estimated_cost_usd: z.number().nonnegative(),
  latency_ms: z.number().int().nonnegative(),
  ...usage,
});
export type AssessFitResponse = z.infer<typeof assessFitResponseSchema>;

// A resume tailored to one job (S2, decision 012), as the AI service sends
// it: snake_case, each line with the facts it rests on. The service already
// checked the ids, the numbers and the skills; the API checks the ids again
// before it stores the resume (as ResumeContent, camelCase)
const resumeLineSchema = z.strictObject({
  text: z.string().min(1).max(400),
  fact_ids: z.array(z.number().int()).max(8),
});

export const tailoredResumeSchema = z.strictObject({
  // What the job asks and the facts the resume shows it with; none: not
  // shown (prompt v4). Absent from an answer of an older prompt
  coverage: z
    .array(
      z.strictObject({
        requirement: z.string().min(1).max(200),
        fact_ids: z.array(z.number().int()).max(6),
      }),
    )
    .max(15)
    .optional(),
  headline: z.string().min(1).max(160),
  // Three or four sentences: longer than a bullet (resume.py SummaryLine)
  summary: resumeLineSchema.extend({ text: z.string().min(1).max(800) }),
  // "Frontend: TypeScript, Angular…", as my CV's Technical Skills
  skill_groups: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(40),
        skills: z.array(z.string().min(1).max(100)).max(15),
      }),
    )
    .max(8),
  experience: z
    .array(
      z.strictObject({
        role_fact_id: z.number().int(),
        title: z.string().max(160),
        company: z.string().max(160),
        dates: z.string().max(80),
        bullets: z
          .array(
            resumeLineSchema.extend({
              fact_ids: z.array(z.number().int()).min(1).max(8),
            }),
          )
          .max(8),
      }),
    )
    .max(15),
});
export type TailoredResume = z.infer<typeof tailoredResumeSchema>;

export const tailorResumeResponseSchema = z.strictObject({
  // Null on a dry run
  resume: tailoredResumeSchema.nullable(),
  model: z.string().min(1),
  prompt_version: z.string().min(1),
  estimated_cost_usd: z.number().nonnegative(),
  latency_ms: z.number().int().nonnegative(),
  ...usage,
});
export type TailorResumeResponse = z.infer<typeof tailorResumeResponseSchema>;

// A short cover letter and an experience summary for one job, as the AI
// service sends them: plain text, each with the facts it rests on. The
// service already checked the ids and the numbers; the API checks the ids
// again before it stores them
const letterTextSchema = z.strictObject({
  text: z.string().min(1).max(2_400),
  fact_ids: z.array(z.number().int()).min(1).max(12),
});

export const LETTER_PARTS = ['cover_letter', 'experience_summary'] as const;
export type LetterPart = (typeof LETTER_PARTS)[number];

// Null for a text not asked for
export const letterSchema = z.strictObject({
  cover_letter: letterTextSchema.nullable(),
  experience_summary: letterTextSchema.nullable(),
});
export type Letter = z.infer<typeof letterSchema>;

export const writeLetterResponseSchema = z.strictObject({
  // Null on a dry run
  letter: letterSchema.nullable(),
  model: z.string().min(1),
  prompt_version: z.string().min(1),
  estimated_cost_usd: z.number().nonnegative(),
  latency_ms: z.number().int().nonnegative(),
  ...usage,
});
export type WriteLetterResponse = z.infer<typeof writeLetterResponseSchema>;
