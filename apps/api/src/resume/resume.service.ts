import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AiService, type FitEstimate } from '../ai/ai.service.js';
import { ExtractionService } from '../ai/extraction.service.js';
import { notRead } from '../ai/not-read.js';
import type { TailoredResume } from '../ai/extraction.js';
import {
  FitRepository,
  type JobToAssess,
  type ProfileForFit,
} from '../ai/fit.repository.js';
import { ContactRepository } from './contact.repository.js';
import { citedFactIds, type ResumeContent } from './resume-content.js';
import {
  ResumesRepository,
  type Resume,
  type ResumeVersion,
} from './resumes.repository.js';

// The model's answer (snake_case, as the AI service speaks) as the resume is
// stored and edited, with what never changes with the job copied from my
// profile as I wrote it: each role's project and my education
export function toContent(
  r: TailoredResume,
  facts: ProfileForFit['facts'],
  job: Pick<JobToAssess, 'title' | 'extraction'>,
): ResumeContent {
  const asked = askedLanguages(job);
  const languages = facts
    .filter((f) => f.kind === 'language' && asked.some((l) => names(f.text, l)))
    .map((f) => ({ text: f.text.trim(), factId: f.id }));
  const about = new Map(facts.map((f) => [f.id, f.about.trim()]));
  const skillGroups = r.skill_groups
    .map((g) => ({
      name: g.name.trim(),
      skills: g.skills.map((s) => s.trim()).filter(Boolean),
    }))
    .filter((g) => g.name && g.skills.length);
  return {
    headline: r.headline.trim(),
    summary: { text: r.summary.text.trim(), factIds: r.summary.fact_ids },
    skillGroups,
    skills: skillGroups.flatMap((g) => g.skills),
    experience: r.experience.map((e) => ({
      roleFactId: e.role_fact_id,
      title: e.title.trim(),
      company: e.company.trim(),
      dates: e.dates.trim(),
      about: about.get(e.role_fact_id) ?? '',
      bullets: e.bullets.map((b) => ({
        text: b.text.trim(),
        factIds: b.fact_ids,
      })),
    })),
    other: education(facts),
    ...(languages.length ? { languages } : {}),
    ...(r.coverage
      ? {
          coverage: r.coverage.map((c) => ({
            requirement: c.requirement.trim(),
            factIds: c.fact_ids,
          })),
        }
      : {}),
  };
}

// Spoken languages a posting may ask for. English is the working language
// of every job I apply to, so asking for it is no reason to list mine
const LANGUAGES = [
  'Polish',
  'German',
  'French',
  'Spanish',
  'Italian',
  'Portuguese',
  'Dutch',
  'Ukrainian',
  'Russian',
  'Czech',
  'Slovak',
  'Romanian',
  'Hungarian',
  'Swedish',
  'Danish',
  'Norwegian',
  'Finnish',
  'Lithuanian',
  'Latvian',
  'Estonian',
  'Turkish',
  'Hebrew',
  'Arabic',
  'Japanese',
  'Chinese',
];

const names = (text: string, word: string) =>
  new RegExp(`\\b${word}\\b`, 'i').test(text);

// The languages other than English the job names: in its title, its
// summary or its required and nice-to-have skills
export function askedLanguages(
  job: Pick<JobToAssess, 'title' | 'extraction'>,
): string[] {
  const e = job.extraction;
  const text = [
    job.title,
    e.summary,
    ...e.must_have.flat(),
    ...e.nice_to_have.flat(),
  ].join(' ');
  return LANGUAGES.filter((l) => names(text, l));
}

// The last year a fact states ("2016–2018" is 2018); 0 for none
const lastYear = (text: string) =>
  Math.max(0, ...(text.match(/\b(?:19|20)\d{2}\b/g) ?? []).map(Number));

// My education as I wrote it, the latest first (as my CV lists it); the
// same on every resume
export function education(
  facts: ProfileForFit['facts'],
): ResumeContent['other'] {
  return facts
    .filter((f) => f.kind === 'education')
    .map((f) => ({
      kind: 'education' as const,
      text: f.text.trim(),
      factId: f.id,
    }))
    .sort((a, b) => lastYear(b.text) - lastYear(a.text));
}

// A role fact's text as the resume heads its section: "Frontend Team Lead,
// Revuze, March 2025–Present" is its title, its company and its dates. The
// dates are the last part when it names a year or "Present"; the title the
// first; the company what lies between. Profile facts are written so (the
// CV reader and the profile page ask for it)
export function roleParts(text: string): {
  title: string;
  company: string;
  dates: string;
} {
  const parts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const last = parts.at(-1) ?? '';
  const dated =
    parts.length > 1 &&
    /\b(?:19|20)\d{2}\b|\b(?:present|now|current)\b/i.test(last);
  const dates = dated ? parts.pop()! : '';
  const [title = '', ...company] = parts;
  return { title, company: company.join(', '), dates };
}

// A resume made again from my profile as it is now, with no model call:
// each role's title, company and dates from its fact, each project's
// description and my education and languages as the profile states them.
// The lines keep their words; a fact I deleted is no longer cited, and a
// bullet left citing none goes. Answers how many lines went
export function refreshed(
  content: ResumeContent,
  facts: ProfileForFit['facts'],
): { content: ResumeContent; dropped: number } {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const kept = (ids: number[]) => ids.filter((id) => byId.has(id));
  let dropped = 0;
  const experience = content.experience
    .filter((e) => byId.get(e.roleFactId)?.kind === 'role')
    .map((e) => {
      const fact = byId.get(e.roleFactId)!;
      const bullets = e.bullets
        .map((b) => ({ ...b, factIds: kept(b.factIds) }))
        .filter((b) => b.factIds.length > 0);
      dropped += e.bullets.length - bullets.length;
      return {
        ...e,
        ...roleParts(fact.text),
        about: fact.about.trim(),
        bullets,
      };
    });
  dropped += content.experience.length - experience.length;
  const languages = (content.languages ?? [])
    .filter((l) => byId.get(l.factId)?.kind === 'language')
    .map((l) => ({ ...l, text: byId.get(l.factId)!.text.trim() }));
  return {
    content: {
      ...content,
      summary: { ...content.summary, factIds: kept(content.summary.factIds) },
      experience,
      other: education(facts),
      ...(content.languages ? { languages } : {}),
      // A requirement whose facts are gone is no longer shown by them
      ...(content.coverage
        ? {
            coverage: content.coverage.map((c) => ({
              ...c,
              factIds: kept(c.factIds),
            })),
          }
        : {}),
    },
    dropped,
  };
}

// What an edit may not do: cite a fact I don't have, put a section on a
// fact that isn't a role, or show a fact as another kind than it is. The
// words are mine to change; where they come from stays checkable.
// Answers the first problem, or null
export function editProblem(
  content: ResumeContent,
  facts: ProfileForFit['facts'],
): string | null {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const unknown = [...citedFactIds(content)].filter((id) => !byId.has(id));
  if (unknown.length) {
    return `Facts ${unknown.join(', ')} are no longer in your profile: take out the lines that cite them`;
  }
  const roles = new Set<number>();
  for (const e of content.experience) {
    if (byId.get(e.roleFactId)!.kind !== 'role') {
      return `Fact ${e.roleFactId} is not a role: a section is one of your roles`;
    }
    if (roles.has(e.roleFactId)) {
      return `Role ${e.roleFactId} has two sections`;
    }
    roles.add(e.roleFactId);
  }
  for (const l of content.languages ?? []) {
    const kind = byId.get(l.factId)!.kind;
    if (kind !== 'language') {
      return `Fact ${l.factId} is ${kind}, not a language`;
    }
  }
  for (const o of content.other) {
    const kind = byId.get(o.factId)!.kind;
    if (kind !== o.kind) {
      return `Fact ${o.factId} is ${kind}, not ${o.kind}`;
    }
  }
  return null;
}

// Resumes tailored to a job (S2, decision 012): the model writes one from my
// facts (tailor, after its cost is shown by estimate), I edit it, and every
// save is a new version, so what went with an application stays as it was.
@Injectable()
export class ResumeService {
  // Jobs being tailored now: a second click doesn't pay twice
  private readonly running = new Set<number>();

  constructor(
    private readonly ai: AiService,
    private readonly extraction: ExtractionService,
    private readonly fit: FitRepository,
    private readonly repo: ResumesRepository,
    private readonly contact: ContactRepository,
  ) {}

  // What tailoring a resume for the job would cost, and the month's budget.
  // A job the AI hasn't read is read first, so both are priced, by past
  // calls
  async estimate(jobId: number): Promise<FitEstimate> {
    try {
      const { job, profile } = await this.input(jobId);
      return await this.ai.estimateResume(
        job,
        profile,
        await this.fit.posting(jobId),
      );
    } catch (err) {
      if (!notRead(err)) throw err;
      return this.ai.estimateFromHistory(['extract_job', 'tailor_resume']);
    }
  }

  // A new version written by the model. 409 resume_running while one is
  // being written for the job; AiError for a refused or failed call
  async tailor(jobId: number): Promise<Resume> {
    // Not read by the AI yet: read now, in the same click
    await this.input(jobId).catch(async (err: unknown) => {
      if (!notRead(err)) throw err;
      await this.extraction.readOne(jobId);
    });
    const { job, profile } = await this.input(jobId);
    if (this.running.has(jobId)) {
      throw new ConflictException({
        code: 'resume_running',
        message: `A resume for job ${jobId} is being written already`,
      });
    }
    this.running.add(jobId);
    try {
      const { resume, call } = await this.ai.tailorResume(
        job,
        profile,
        await this.fit.posting(jobId),
      );
      const saved = await this.repo.saveTailored(
        call,
        jobId,
        profile.version,
        toContent(resume, profile.facts, job),
      );
      if (!saved) throw new NotFoundException(`Job ${jobId} not found`);
      return saved;
    } finally {
      this.running.delete(jobId);
    }
  }

  // My edit of one of the job's versions, saved as the next version. 404
  // for no such job or a version of another job; 400 unknown_facts when
  // it cites what my profile doesn't hold
  async edit(
    jobId: number,
    basedOnId: number,
    content: ResumeContent,
  ): Promise<Resume> {
    const base = await this.repo.get(basedOnId);
    if (base?.jobId !== jobId) {
      throw new NotFoundException(
        `Job ${jobId} has no resume version ${basedOnId}`,
      );
    }
    const profile = await this.fit.profile();
    const problem = editProblem(content, profile.facts);
    if (problem) {
      throw new BadRequestException({
        code: 'unknown_facts',
        message: problem,
      });
    }
    // Made from the same facts as the version it started from: an edit of
    // an outdated version stays outdated
    const saved = await this.repo.saveEdit(
      jobId,
      basedOnId,
      base.profileVersion,
      content,
    );
    if (!saved) throw new NotFoundException(`Job ${jobId} not found`);
    return saved;
  }

  // A version made again from my profile as it is now, free (refreshed),
  // saved as the next version on today's profile. 404 for a version of
  // another job
  async refresh(
    jobId: number,
    basedOnId: number,
  ): Promise<{ resume: Resume; dropped: number }> {
    const base = await this.repo.get(basedOnId);
    if (base?.jobId !== jobId) {
      throw new NotFoundException(
        `Job ${jobId} has no resume version ${basedOnId}`,
      );
    }
    const profile = await this.fit.profile();
    const { content, dropped } = refreshed(base.content, profile.facts);
    const saved = await this.repo.saveEdit(
      jobId,
      basedOnId,
      profile.version,
      content,
    );
    if (!saved) throw new NotFoundException(`Job ${jobId} not found`);
    return { resume: saved, dropped };
  }

  // The job's versions, newest first, whether one is being written now,
  // and the email and name its resumes show when I picked them (null: my
  // default)
  async list(jobId: number): Promise<{
    running: boolean;
    versions: ResumeVersion[];
    email: string | null;
    fullName: string | null;
  }> {
    const [versions, pick] = await Promise.all([
      this.repo.list(jobId),
      this.repo.pick(jobId),
    ]);
    return { running: this.running.has(jobId), versions, ...pick };
  }

  // The email and/or name this job's resumes show: one of mine, or null for
  // my default; a field left out stays. 400 unknown_email / unknown_name for
  // one not in my contact; 404 for no job
  async setContact(
    jobId: number,
    patch: { email?: string | null; fullName?: string | null },
  ): Promise<void> {
    const contact = await this.contact.get();
    if (patch.email != null && !contact.emails.includes(patch.email)) {
      throw new BadRequestException({
        code: 'unknown_email',
        message: 'Add this email to your contact in Profile first',
      });
    }
    if (patch.fullName != null && !contact.fullNames.includes(patch.fullName)) {
      throw new BadRequestException({
        code: 'unknown_name',
        message: 'Add this name to your contact in Profile first',
      });
    }
    if (!(await this.repo.setPick(jobId, patch))) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
  }

  async get(id: number): Promise<Resume> {
    const resume = await this.repo.get(id);
    if (!resume) throw new NotFoundException(`Resume ${id} not found`);
    return resume;
  }

  // As FitService reads it: the job as the model read it, and my facts
  private async input(jobId: number) {
    const [found, profile] = await Promise.all([
      this.fit.job(jobId),
      this.fit.profile(),
    ]);
    if (found === 'missing') {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
    if (found === 'not_extracted') {
      throw new ConflictException({
        code: 'job_not_extracted',
        message: `Job ${jobId} isn't read by the model yet: a resume is tailored to that reading`,
      });
    }
    if (!profile.facts.length) {
      throw new ConflictException({
        code: 'profile_no_facts',
        message:
          'Add facts to the profile first: a resume is written from them',
      });
    }
    return { job: found, profile };
  }
}
