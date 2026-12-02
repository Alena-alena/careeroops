import { z } from 'zod';

// A cover letter and an experience summary for one job, as stored in
// letters.content and as the page edits them: plain text to paste into an
// application form, each pointing at the profile facts it comes from
// (factIds), so the page can show its sources and code can check that
// nothing in it is invented.

const groundedTextSchema = z.object({
  text: z.string().trim().min(1).max(3_000),
  factIds: z.array(z.number().int().positive()).max(12),
});

// Either text or both: a version holds the ones written or edited in it
export const letterContentSchema = z
  .object({
    coverLetter: groundedTextSchema.optional(),
    experienceSummary: groundedTextSchema.optional(),
  })
  .refine((c) => c.coverLetter || c.experienceSummary, {
    message: 'Write a cover letter, an experience summary or both',
  });
export type LetterContent = z.infer<typeof letterContentSchema>;

export const citedFactIds = (c: LetterContent): Set<number> =>
  new Set([
    ...(c.coverLetter?.factIds ?? []),
    ...(c.experienceSummary?.factIds ?? []),
  ]);
