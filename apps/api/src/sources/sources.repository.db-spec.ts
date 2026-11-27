import { asc, eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import {
  applications,
  companies,
  ingestRuns,
  jobs,
  sources,
} from '../db/schema.js';
import { SourcesRepository } from './sources.repository.js';

describe('SourcesRepository (database)', () => {
  let db: Db;
  let pool: Pool;
  let repository: SourcesRepository;
  let companyId: number;
  let sourceId: number;

  const addJob = async (externalId: string, closedAt: Date | null = null) => {
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId,
        companyId,
        externalId,
        title: `Job ${externalId}`,
        applyUrl: 'https://example.com',
        contentHash: externalId,
        closedAt,
      })
      .returning({ id: jobs.id });
    return row.id;
  };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repository = new SourcesRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Netlify' })
      .returning({ id: companies.id });
    [{ id: sourceId }] = await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'netlify' })
      .returning({ id: sources.id });
  });

  it('deletes untouched jobs and keeps the ones with an application, closed', async () => {
    await addJob('1');
    const noted = await addJob('2');
    const closedBefore = new Date('2026-11-20T00:00:00Z');
    const marked = await addJob('3', closedBefore);
    await db.insert(applications).values([
      { jobId: noted, note: 'Ask about the team' },
      { jobId: marked, status: 'applied' },
    ]);
    await db.insert(ingestRuns).values({ sourceId, status: 'succeeded' });

    await expect(repository.delete(sourceId)).resolves.toEqual({
      deletedJobs: 1,
      keptJobs: 2,
    });

    const left = await db.select().from(jobs).orderBy(asc(jobs.externalId));
    expect(left.map((j) => j.externalId)).toEqual(['2', '3']);
    for (const job of left) {
      expect(job.sourceId).toBeNull();
      expect(job.companyId).toBe(companyId);
      expect(job.closedAt).toBeInstanceOf(Date);
    }
    // A job that was already closed keeps its date
    expect(left[1].closedAt).toEqual(closedBefore);
    expect(await db.select().from(sources)).toHaveLength(0);
    expect(await db.select().from(ingestRuns)).toHaveLength(0);
    expect(await db.select().from(applications)).toHaveLength(2);
  });

  it('list counts open, all and marked jobs and shows the newest run', async () => {
    const marked = await addJob('1');
    // Open but first seen a month ago: not new
    const old = await addJob('2');
    await db
      .update(jobs)
      .set({ firstSeenAt: new Date(Date.now() - 30 * 86_400_000) })
      .where(eq(jobs.id, old));
    await addJob('3', new Date());
    await db.insert(applications).values({ jobId: marked, status: 'applied' });
    await db.insert(ingestRuns).values([
      { sourceId, status: 'failed', startedAt: new Date('2026-11-20') },
      { sourceId, status: 'succeeded', startedAt: new Date('2026-11-21') },
    ]);
    // A source with no jobs and no runs
    await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'netlify2' });

    const [first, second] = await repository.list();

    expect(first).toMatchObject({
      openJobs: 2,
      newJobs: 1,
      totalJobs: 3,
      markedJobs: 1,
    });
    expect(first.lastRun?.status).toBe('succeeded');
    expect(second).toMatchObject({
      openJobs: 0,
      newJobs: 0,
      totalJobs: 0,
      markedJobs: 0,
    });
    expect(second.lastRun).toBeNull();
  });

  it('delete returns null for a source that does not exist', async () => {
    await expect(repository.delete(999)).resolves.toBeNull();
  });

  it('the database itself refuses to delete a job I touched', async () => {
    const id = await addJob('1');
    await db.insert(applications).values({ jobId: id, status: 'interested' });

    await expect(db.delete(jobs).where(eq(jobs.id, id))).rejects.toThrow();
  });
});
