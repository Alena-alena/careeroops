import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { FitService } from '../ai/fit.service.js';
import type { Db } from '../db/db.module.js';
import { companies, cvFiles, jobs, resumes, sources } from '../db/schema.js';
import type { ResumeContent } from '../resume/resume-content.js';
import { FeedRepository } from './feed.repository.js';
import { JobsService } from './jobs.service.js';

const content: ResumeContent = {
  headline: 'Senior Frontend Engineer',
  summary: { text: 'Frontend lead.', factIds: [] },
  experience: [],
  skills: [],
  other: [],
};

// Which document went with an application: a CV file, or one of the
// resume versions tailored to that job (S2)
describe('The resume I sent (database)', () => {
  let db: Db;
  let pool: Pool;
  let service: JobsService;
  let jobId: number;
  let otherJobId: number;
  let resumeId: number;
  let otherResumeId: number;
  let cvId: number;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    service = new JobsService(new FeedRepository(db), {} as FitService);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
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
    [{ id: jobId }, { id: otherJobId }] = await db
      .insert(jobs)
      .values(
        ['a', 'b'].map((x) => ({
          sourceId: source.id,
          companyId: company.id,
          externalId: x,
          title: `Job ${x}`,
          applyUrl: `https://example.com/${x}`,
          contentHash: x,
        })),
      )
      .returning({ id: jobs.id });
    [{ id: resumeId }, { id: otherResumeId }] = await db
      .insert(resumes)
      .values(
        [jobId, otherJobId].map((j) => ({
          jobId: j,
          version: 1,
          source: 'ai' as const,
          content,
          profileVersion: 1,
        })),
      )
      .returning({ id: resumes.id });
    [{ id: cvId }] = await db
      .insert(cvFiles)
      .values({ filename: 'cv.pdf', storageKey: 'k', size: 1, sha256: 's' })
      .returning({ id: cvFiles.id });
  });

  it('notes the resume version sent with an application', async () => {
    const { application } = await service.saveApplication(jobId, {
      status: 'applied',
      note: null,
      resumeId,
    });
    expect(application).toMatchObject({
      status: 'applied',
      resumeId,
      cvId: null,
    });
    // A later status keeps it
    const later = await service.saveApplication(jobId, {
      status: 'interview',
      note: null,
    });
    expect(later.application?.resumeId).toBe(resumeId);
  });

  it('keeps one sent document: a CV replaces the resume and back', async () => {
    await service.saveApplication(jobId, {
      status: 'applied',
      note: null,
      resumeId,
    });
    const cv = await service.saveApplication(jobId, {
      status: 'applied',
      note: null,
      cvId,
    });
    expect(cv.application).toMatchObject({ cvId, resumeId: null });
    const back = await service.saveApplication(jobId, {
      status: 'applied',
      note: null,
      resumeId,
    });
    expect(back.application).toMatchObject({ cvId: null, resumeId });
    await expect(
      service.saveApplication(jobId, {
        status: 'applied',
        note: null,
        cvId,
        resumeId,
      }),
    ).rejects.toMatchObject({ response: { code: 'cv_and_resume' } });
  });

  it("refuses another job's resume", async () => {
    await expect(
      service.saveApplication(jobId, {
        status: 'applied',
        note: null,
        resumeId: otherResumeId,
      }),
    ).rejects.toMatchObject({ response: { code: 'unknown_resume' } });
  });
});
