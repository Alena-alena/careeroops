import { z } from 'zod';

// A resume tailored to one job (S2), as stored in resumes.content and as the
// page edits it. Every line that says something about me points at the
// profile facts it comes from (factIds), so the page can show its sources
// and code can check that nothing in it is invented. My contact details are
// not part of it: they come from resume_contact when the resume is shown or
// printed, and never go to the model.

const factIds = z.array(z.number().int().positive()).max(8);

// One line of the resume with its sources: a bullet, the summary
export const groundedLineSchema = z.object({
  text: z.string().trim().min(1).max(600),
  factIds,
});

// One past role, from a "role" fact: its title, company and dates as the
// fact states them, then the bullets chosen and reworded for this job
export const experienceSchema = z.object({
  roleFactId: z.number().int().positive(),
  // May be empty, as the model may leave it: the role fact still says it
  title: z.string().trim().max(160),
  company: z.string().trim().max(160),
  dates: z.string().trim().max(80),
  bullets: z
    .array(groundedLineSchema.extend({ factIds: factIds.min(1) }))
    .max(10),
});

// Education, certifications and spoken languages: shown as the fact says
export const otherSchema = z.object({
  kind: z.enum(['education', 'certification', 'language']),
  text: z.string().trim().min(1).max(300),
  factId: z.number().int().positive(),
});

export const resumeContentSchema = z.object({
  // The line under my name, for this job ("Senior Frontend Engineer")
  headline: z.string().trim().max(160),
  summary: groundedLineSchema,
  experience: z.array(experienceSchema).max(15),
  // Most relevant to the job first; names from my skills
  skills: z.array(z.string().trim().min(1).max(100)).max(40),
  other: z.array(otherSchema).max(20),
});

export type ResumeContent = z.infer<typeof resumeContentSchema>;
export type GroundedLine = z.infer<typeof groundedLineSchema>;

// Every fact id the resume cites, to check against the profile
export function citedFactIds(content: ResumeContent): Set<number> {
  const ids = new Set<number>(content.summary.factIds);
  for (const role of content.experience) {
    ids.add(role.roleFactId);
    for (const b of role.bullets) for (const id of b.factIds) ids.add(id);
  }
  for (const o of content.other) ids.add(o.factId);
  return ids;
}
