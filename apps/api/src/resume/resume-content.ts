import { z } from 'zod';

// A resume tailored to one job (S2), as stored in resumes.content and as the
// page edits it, laid out as my own CV: headline, summary, skills in groups,
// experience by company, education. Every line that says something about me
// points at the profile facts it comes from (factIds), so the page can show
// its sources and code can check that nothing in it is invented. What never
// changes with the job is copied from my profile by code, not written by
// the model: each role's project description and my education. My contact
// details are not part of it: they come from resume_contact when the resume
// is shown or printed, and never go to the model.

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
  // The project, as the role fact's "about" says (absent in resumes made
  // before it existed)
  about: z.string().trim().max(1_000).optional(),
  bullets: z
    .array(groundedLineSchema.extend({ factIds: factIds.min(1) }))
    .max(10),
});

// My education, as the fact says, newest first. Resumes made before 2 Dec
// 2026 hold certifications and languages here too
export const otherSchema = z.object({
  kind: z.enum(['education', 'certification', 'language']),
  text: z.string().trim().min(1).max(300),
  factId: z.number().int().positive(),
});

const factId = z.number().int().positive();

export const skillGroupSchema = z.object({
  name: z.string().trim().min(1).max(40),
  skills: z.array(z.string().trim().min(1).max(100)).min(1).max(15),
});

export const resumeContentSchema = z.object({
  // The line under my name, for this job ("Senior Frontend Engineer")
  headline: z.string().trim().max(160),
  // Three or four sentences: longer than a bullet
  summary: groundedLineSchema.extend({
    text: z.string().trim().min(1).max(1_000),
  }),
  experience: z.array(experienceSchema).max(15),
  // "Frontend: TypeScript, Angular…", the job's first (absent in resumes
  // made before 2 Dec 2026, which have only the flat list)
  skillGroups: z.array(skillGroupSchema).max(8).optional(),
  // Every skill in the resume, most relevant to the job first; names from my
  // skills. With groups, the groups' skills in their order
  skills: z.array(z.string().trim().min(1).max(100)).max(60),
  other: z.array(otherSchema).max(20),
  // My language facts, only when the job asks for a language other than
  // English (Polish, German…); absent otherwise and in older resumes
  languages: z
    .array(z.object({ text: z.string().trim().min(1).max(300), factId }))
    .max(5)
    .optional(),
  // What the job asks, and the facts the resume shows each with; none: no
  // fact shows it. Written with the version (prompt v4), kept as it was
  // through edits; absent in older resumes
  coverage: z
    .array(
      z.object({
        requirement: z.string().trim().min(1).max(200),
        factIds: z.array(factId).max(6),
      }),
    )
    .max(15)
    .optional(),
});

export type ResumeContent = z.infer<typeof resumeContentSchema>;
export type GroundedLine = z.infer<typeof groundedLineSchema>;
export type SkillGroup = z.infer<typeof skillGroupSchema>;

// Every fact id the resume cites, to check against the profile
export function citedFactIds(content: ResumeContent): Set<number> {
  const ids = new Set<number>(content.summary.factIds);
  for (const role of content.experience) {
    ids.add(role.roleFactId);
    for (const b of role.bullets) for (const id of b.factIds) ids.add(id);
  }
  for (const o of content.other) ids.add(o.factId);
  for (const l of content.languages ?? []) ids.add(l.factId);
  return ids;
}
