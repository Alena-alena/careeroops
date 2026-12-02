import type { ExtractionService } from '../ai/extraction.service.js';
import type { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import { type AiClient, type FitInput } from '../ai/ai-client.js';
import { AiRepository } from '../ai/ai.repository.js';
import { AiService } from '../ai/ai.service.js';
import extractExample from '../ai/extract-job.example.json' with { type: 'json' };
import type { TailorResumeResponse } from '../ai/extraction.js';
import { FitRepository } from '../ai/fit.repository.js';
import example from '../ai/tailor-resume.example.json' with { type: 'json' };
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  jobExtractions,
  jobs,
  llmCalls,
  profile,
  profileFacts,
  resumeEmails,
  sources,
} from '../db/schema.js';
import { ContactRepository } from './contact.repository.js';
import { ResumeService } from './resume.service.js';
import { ResumesRepository } from './resumes.repository.js';

const settings: Partial<Env> = { LLM_MONTHLY_BUDGET_USD: 5, NODE_ENV: 'test' };
const config = {
  get: (key: keyof Env) => settings[key],
} as unknown as ConfigService<Env, true>;

const tailored = example as TailorResumeResponse;

describe('Resumes (database)', () => {
  let db: Db;
  let pool: Pool;
  let jobId: number;
  let calls: FitInput[];
  let reads: number[];
  let answer: () => Promise<TailorResumeResponse>;

  const service = () => {
    const client = {
      configured: true,
      tailorResume: async (input: FitInput) => {
        calls.push(input);
        return input.dryRun ? { ...tailored, resume: null } : answer();
      },
    } as unknown as AiClient;
    const fit = new FitRepository(db);
    const ai = new AiService(client, new AiRepository(db), fit, config);
    // Reading a job is ExtractionService's, tested in src/ai: here it is
    // only asked for
    const extraction = {
      readOne: async (id: number) => {
        reads.push(id);
      },
    } as unknown as ExtractionService;
    return new ResumeService(
      ai,
      extraction,
      fit,
      new ResumesRepository(db),
      new ContactRepository(db),
    );
  };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    calls = [];
    reads = [];
    answer = async () => tailored;
    const [company] = await db
      .insert(companies)
      .values({ name: 'Acme' })
      .returning();
    const [source] = await db
      .insert(sources)
      .values({
        provider: 'greenhouse',
        boardId: 'acme',
        companyId: company.id,
      })
      .returning();
    const [job] = await db
      .insert(jobs)
      .values({
        sourceId: source.id,
        companyId: company.id,
        externalId: 'fe',
        title: 'Senior Frontend Engineer',
        applyUrl: 'https://example.com/fe',
        contentHash: 'hash-fe',
      })
      .returning();
    jobId = job.id;
    await db.insert(jobExtractions).values({
      jobId,
      contentHash: 'hash-fe',
      model: 'gpt-6-luna',
      promptVersion: 'extract_job/v2',
      data: extractExample.data as never,
    });
    await db.insert(profile).values({ id: 1, version: 3, fitVersion: 3 });
    // The ids the example cites
    await db
      .insert(profileFacts)
      .overridingSystemValue()
      .values(
        (
          [
            [1, 'role', 'Frontend Team Lead, Revuze, March 2025 - Present'],
            [2, 'role', 'Senior Frontend Engineer, Getty Images, 2018 - 2025'],
            [
              3,
              'achievement',
              'Cut the Playwright pipeline from 90 to 40 minutes',
            ],
            [4, 'project', 'Built a shared React component library'],
            [5, 'education', 'MSc Computer Science, 2012'],
          ] as const
        ).map(([id, kind, text], position) => ({
          id,
          kind,
          text,
          skills: [],
          position,
        })),
      );
  });

  it('shows the cost first, with no model call stored', async () => {
    await expect(service().estimate(jobId)).resolves.toMatchObject({
      estimatedCostUsd: 0.0021,
      budgetUsd: 5,
    });
    expect(calls[0]).toMatchObject({ dryRun: true });
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  it('stores each tailoring as the next version, with its call', async () => {
    const resumes = service();
    const first = await resumes.tailor(jobId);
    expect(first).toMatchObject({
      jobId,
      version: 1,
      source: 'ai',
      profileVersion: 3,
      stale: false,
      model: 'gpt-6-luna',
      promptVersion: 'tailor_resume/v3',
      content: {
        summary: { factIds: [1, 3, 4] },
        experience: [{ roleFactId: 1 }, { roleFactId: 2 }],
      },
    });
    const second = await resumes.tailor(jobId);
    expect(second.version).toBe(2);
    const logged = await db.select().from(llmCalls);
    expect(logged.map((c) => c.task)).toEqual([
      'tailor_resume',
      'tailor_resume',
    ]);

    // My profile changed: the versions are marked, newest first
    await db.update(profile).set({ version: 4, fitVersion: 4 });
    const list = await resumes.list(jobId);
    expect(list.running).toBe(false);
    expect(list.versions.map((v) => [v.version, v.stale])).toEqual([
      [2, true],
      [1, true],
    ]);
    expect(list.versions[0]).not.toHaveProperty('content');
  });

  it('refuses a resume citing a fact the profile lacks, and logs its cost', async () => {
    const lie = structuredClone(tailored);
    lie.resume!.experience[0].bullets[0].fact_ids = [99];
    answer = async () => lie;
    await expect(service().tailor(jobId)).rejects.toMatchObject({
      code: 'ai_bad_response',
    });
    expect(await service().list(jobId)).toMatchObject({ versions: [] });
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({
      task: 'tailor_resume',
      status: 'bad_response',
    });
  });

  it('does not pay twice for a second click while one is written', async () => {
    let finish!: () => void;
    answer = () =>
      new Promise((resolve) => {
        finish = () => resolve(tailored);
      });
    const resumes = service();
    const running = resumes.tailor(jobId);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect((await resumes.list(jobId)).running).toBe(true);
    await expect(resumes.tailor(jobId)).rejects.toMatchObject({
      response: { code: 'resume_running' },
    });
    finish();
    await running;
    expect(calls).toHaveLength(1);
  });

  it('saves my edit as the next version, based on the one I edited', async () => {
    const resumes = service();
    const ai = await resumes.tailor(jobId);
    const content = structuredClone(ai.content);
    content.experience[0].bullets[0].text = 'Halved the test pipeline time.';
    const edited = await resumes.edit(jobId, ai.id, content);
    expect(edited).toMatchObject({
      version: 2,
      source: 'edit',
      basedOnId: ai.id,
      model: null,
    });
    expect(
      (await resumes.get(edited.id)).content.experience[0].bullets[0],
    ).toEqual({ text: 'Halved the test pipeline time.', factIds: [3] });
    // The version it started from is untouched
    expect((await resumes.get(ai.id)).content).toEqual(ai.content);

    // An edit of an outdated version is made from the same old facts: it
    // stays outdated
    await db.update(profile).set({ version: 4, fitVersion: 4 });
    const later = await resumes.edit(jobId, ai.id, content);
    expect(later).toMatchObject({ version: 3, profileVersion: 3, stale: true });
  });

  it('refuses an edit of another job, or citing a fact I deleted', async () => {
    const resumes = service();
    const ai = await resumes.tailor(jobId);
    await expect(
      resumes.edit(jobId + 1, ai.id, ai.content),
    ).rejects.toMatchObject({ status: 404 });
    await db.delete(profileFacts).where(sql`id = 4`);
    await expect(resumes.edit(jobId, ai.id, ai.content)).rejects.toMatchObject({
      response: { code: 'unknown_facts' },
    });
  });

  it('logs the call but stores no resume when the job went meanwhile', async () => {
    answer = async () => {
      await db.delete(jobs);
      return tailored;
    };
    await expect(service().tailor(jobId)).rejects.toMatchObject({
      status: 404,
    });
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({ status: 'ok', jobId: null });
  });

  it('prices and reads a job the AI has not read, in the same click', async () => {
    await db.delete(jobExtractions);
    // Priced by past calls (none yet: the fallbacks), half again on top
    const estimate = await service().estimate(jobId);
    expect(estimate.estimatedCostUsd).toBeCloseTo((0.0005 + 0.002) * 1.5);
    expect(calls).toEqual([]);
    // Writing reads it first; this stub reads nothing, so it stays unread
    await expect(service().tailor(jobId)).rejects.toMatchObject({
      response: { code: 'job_not_extracted' },
    });
    expect(reads).toEqual([jobId]);
  });

  it('makes a version again from my profile as it is now, with no model call', async () => {
    const resumes = service();
    const ai = await resumes.tailor(jobId);
    await db
      .update(profileFacts)
      .set({ text: 'Frontend Team Lead, Revuze, April 2025 - Present' })
      .where(sql`id = 1`);
    await db.update(profile).set({ version: 4, fitVersion: 4 });
    const { resume, dropped } = await resumes.refresh(jobId, ai.id);
    expect(dropped).toBe(0);
    expect(resume).toMatchObject({
      version: 2,
      source: 'edit',
      basedOnId: ai.id,
      profileVersion: 4,
      stale: false,
    });
    expect(resume.content.experience[0]).toMatchObject({
      title: 'Frontend Team Lead',
      company: 'Revuze',
      dates: 'April 2025 - Present',
    });
    expect(calls).toHaveLength(1);
    await expect(resumes.refresh(jobId + 1, ai.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('shows the email and name I pick for this job, ones of mine, or my defaults', async () => {
    const resumes = service();
    expect(await resumes.list(jobId)).toMatchObject({
      email: null,
      fullName: null,
    });
    await expect(
      resumes.setContact(jobId, { email: 'work@example.com' }),
    ).rejects.toMatchObject({ response: { code: 'unknown_email' } });
    await expect(
      resumes.setContact(jobId, { fullName: 'Alena P.' }),
    ).rejects.toMatchObject({ response: { code: 'unknown_name' } });
    await new ContactRepository(db).save({
      fullName: 'Olena P.',
      fullNames: ['Olena P.', 'Alena P.'],
      email: 'me@example.com',
      emails: ['me@example.com', 'work@example.com'],
      phone: '',
      location: '',
      links: [],
    });
    await resumes.setContact(jobId, { email: 'work@example.com' });
    // The name, picked after, leaves the email as it is
    await resumes.setContact(jobId, { fullName: 'Alena P.' });
    expect(await resumes.list(jobId)).toMatchObject({
      email: 'work@example.com',
      fullName: 'Alena P.',
    });
    await resumes.setContact(jobId, { email: null });
    expect(await resumes.list(jobId)).toMatchObject({
      email: null,
      fullName: 'Alena P.',
    });
    // Both back to my defaults: nothing kept
    await resumes.setContact(jobId, { fullName: null });
    expect(await db.select().from(resumeEmails)).toEqual([]);
    await expect(
      resumes.setContact(jobId + 1, { email: null }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('says why a job cannot have a resume yet', async () => {
    await expect(service().tailor(jobId + 1)).rejects.toMatchObject({
      status: 404,
    });
    await db.delete(profileFacts);
    await expect(service().estimate(jobId)).rejects.toMatchObject({
      response: { code: 'profile_no_facts' },
    });
    expect(calls).toEqual([]);
  });
});
