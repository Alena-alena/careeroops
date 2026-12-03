import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { applicationStatus, locationFit, workMode } from '../db/schema.js';
import { LEVELS, ROLES } from '../eval/baseline.js';

const INT_MAX = 2_147_483_647;

// "Posted within": how far back, in days
export const POSTED_DAYS = { '1d': 1, '7d': 7, '30d': 30 } as const;
export type Posted = keyof typeof POSTED_DAYS;

// The latest AI verdict of a job, or `none` for one not assessed
export const FIT_FILTERS = ['ready', 'stretch', 'not_yet', 'none'] as const;

// My status of a job, or `none` for a job I never touched
export const STATUS_FILTERS = [
  ...applicationStatus.enumValues,
  'none',
] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

// Query-string filters of the feed. Every value arrives as a string;
// a bad one is a 400 that names the field.
export const feedFilters = z.object({
  // Matches the title or the company name
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => v || undefined),
  // One or more: ?companyId=1&companyId=2 (Express gives a string for one
  // value and an array for several, so a single one is wrapped)
  companyId: z
    .preprocess(
      (v) => (v === undefined ? undefined : [v].flat()),
      z.array(z.coerce.number().int().positive().max(INT_MAX)).max(100),
    )
    .optional(),
  // The jobs one source brought in, its copies of jobs another source also
  // lists included (Sources → a source → its jobs in the feed)
  sourceId: z.coerce.number().int().positive().max(INT_MAX).optional(),
  status: z.enum(STATUS_FILTERS).optional(),
  // Only jobs the site says few people applied to (Djinni counts them):
  // at most FEW_APPLICANTS
  fewApplicants: z.stringbool().optional(),
  // Jobs I marked Not interested stay out of the way unless asked for. The
  // web app sends hide by default; the API's own default changes nothing.
  notInterested: z.enum(['hide', 'show']).default('show'),
  // Jobs a rule set aside (outside my countries, none of my roles: M5)
  // likewise: the web app sends hide by default, and a job I marked stays
  setAside: z.enum(['hide', 'show']).default('show'),
  posted: z.enum(['1d', '7d', '30d']).optional(),
  // Only jobs that the last successful sync of their source brought in
  new: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  // Closed jobs are hidden unless asked for
  closed: z.enum(['hide', 'include', 'only']).default('hide'),
  // The location label code gave the job against my countries
  location: z.enum(locationFit.enumValues).optional(),
  // From the model's reading (M6): one or more role families and levels
  // (?role=frontend&role=fullstack); a job not read yet matches none
  role: z
    .preprocess(
      (v) => (v === undefined ? undefined : [v].flat()),
      z.array(z.enum(ROLES)).max(ROLES.length),
    )
    .optional(),
  level: z
    .preprocess(
      (v) => (v === undefined ? undefined : [v].flat()),
      z.array(z.enum(LEVELS)).max(LEVELS.length),
    )
    .optional(),
  // The work format, the model's when it read one, else the location line's
  workMode: z.enum(workMode.enumValues).optional(),
  // stated: the posting names a pay; not_below: hide the jobs whose pay is
  // known to be below my minimum (unknown pay stays)
  pay: z.enum(['stated', 'not_below']).optional(),
  // The latest AI verdict (M7), one or more: ?fit=ready&fit=stretch is
  // "Worth applying"; none: not assessed
  fit: z
    .preprocess(
      (v) => (v === undefined ? undefined : [v].flat()),
      z.array(z.enum(FIT_FILTERS)).max(FIT_FILTERS.length),
    )
    .optional(),
});
export type FeedFilters = z.infer<typeof feedFilters>;

// "Few applicants": on Djinni a job usually gathers 50 to 300, a crowded
// one over 500
export const FEW_APPLICANTS = 30;

export const feedQuery = feedFilters.extend({
  // Newest first, or best fit first: by the AI verdict, then by score (jobs
  // a rule set aside after the rest), newest first within a score
  sort: z.enum(['new', 'fit']).default('new'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type FeedQuery = z.infer<typeof feedQuery>;

// Where the previous page ended: the feed is ordered by (first_seen_at, id)
// descending, so the next page starts strictly below this pair. `at` is the
// time as Postgres wrote it, to the microsecond: a JS Date keeps only
// milliseconds, and a cut time would skip rows that share it. Sorted by fit,
// the order is (fit key, first_seen_at, id) and the cursor carries the key.
export type Cursor = { at: string; id: number; fit?: number };

// Opaque to the client: base64url of [ISO time, id] or [ISO time, id, fit
// key]. Opaque so the client never builds or edits one, and the order can
// change without breaking it.
export function encodeCursor({ at, id, fit }: Cursor): string {
  const parts = fit === undefined ? [at, id] : [at, id, fit];
  return Buffer.from(JSON.stringify(parts)).toString('base64url');
}

// A cursor from the other sort is refused too: it marks a place in another
// order
export function decodeCursor(
  cursor: string,
  sort: 'new' | 'fit' = 'new',
): Cursor {
  try {
    const head = [
      z.iso.datetime(),
      z.number().int().positive().max(INT_MAX),
    ] as const;
    const parts = JSON.parse(
      Buffer.from(cursor, 'base64url').toString(),
    ) as unknown;
    if (sort === 'fit') {
      const [at, id, fit] = z
        .tuple([...head, z.number().int().min(-1).max(10_000)])
        .parse(parts);
      return { at, id, fit };
    }
    const [at, id] = z.tuple([...head]).parse(parts);
    return { at, id };
  } catch {
    throw new BadRequestException({
      code: 'invalid_cursor',
      message: 'The cursor is not one this API gave out: start from page one',
    });
  }
}

// `%`, `_` and `\` are wildcards in ILIKE: "100%" must match the text
// "100%", not "100 and anything"
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, '\\$&')}%`;
}
