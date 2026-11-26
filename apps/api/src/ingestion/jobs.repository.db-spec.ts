import { asc, eq, sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { companies, ingestRuns, jobs, sources } from '../db/schema.js';
import { JobsRepository } from './jobs.repository.js';
import type { NormalizedJob } from './normalize-job.js';

const job = (
  id: string,
  overrides: Partial<NormalizedJob> = {},
): NormalizedJob => ({
  externalId: id,
  title: `Engineer ${id}`,
  descriptionText: `About job ${id}`,
  applyUrl: `https://job-boards.greenhouse.io/netlify/jobs/${id}`,
  locationRaw: 'Remote',
  postedAt: new Date('2026-11-01T00:00:00Z'),
  contentHash: `hash-${id}`,
  ...overrides,
});

describe('JobsRepository.upsertJobs (database)', () => {
  let db: Db;
  let pool: Pool;
  let repository: JobsRepository;
  let companyId: number;
  let sourceId: number;

  const newRun = async (source = sourceId) => {
    const [run] = await db
      .insert(ingestRuns)
      .values({ sourceId: source })
      .returning({ id: ingestRuns.id });
    return run.id;
  };
  const upsert = async (
    list: NormalizedJob[],
    seenAt: Date,
    source = sourceId,
  ) =>
    repository.upsertJobs({
      sourceId: source,
      companyId,
      runId: await newRun(source),
      seenAt,
      jobs: list,
    });
  const rows = () => db.select().from(jobs).orderBy(asc(jobs.externalId));

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repository = new JobsRepository(db);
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

  const day1 = new Date('2026-11-27T07:00:00Z');
  const day2 = new Date('2026-11-28T07:00:00Z');

  it('inserts every job of the first run as new', async () => {
    await expect(upsert([job('1'), job('2')], day1)).resolves.toEqual({
      new: 2,
      updated: 0,
      unchanged: 0,
    });

    const saved = await rows();
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({
      sourceId,
      companyId,
      title: 'Engineer 1',
      firstSeenAt: day1,
      firstSeenRunId: 1,
      lastSeenAt: day1,
      closedAt: null,
    });
  });

  it('a second run with the same jobs is all unchanged and keeps first_seen', async () => {
    await upsert([job('1'), job('2')], day1);

    await expect(upsert([job('1'), job('2')], day2)).resolves.toEqual({
      new: 0,
      updated: 0,
      unchanged: 2,
    });

    for (const row of await rows()) {
      expect(row).toMatchObject({
        firstSeenAt: day1,
        firstSeenRunId: 1,
        lastSeenAt: day2,
      });
    }
  });

  it('counts a job with a new hash as updated and stores the new content', async () => {
    await upsert([job('1'), job('2')], day1);

    const result = await upsert(
      [
        job('1', { title: 'Staff Engineer', contentHash: 'hash-1-v2' }),
        job('2'),
      ],
      day2,
    );

    expect(result).toEqual({ new: 0, updated: 1, unchanged: 1 });
    expect((await rows())[0]).toMatchObject({
      title: 'Staff Engineer',
      contentHash: 'hash-1-v2',
      firstSeenRunId: 1,
    });
  });

  it('notices a job changed by hand in the database', async () => {
    await upsert([job('1')], day1);
    await db
      .update(jobs)
      .set({ contentHash: 'edited-by-hand' })
      .where(eq(jobs.externalId, '1'));

    await expect(upsert([job('1')], day2)).resolves.toEqual({
      new: 0,
      updated: 1,
      unchanged: 0,
    });
    expect((await rows())[0].contentHash).toBe('hash-1');
  });

  it('reopens a closed job that is back on the board', async () => {
    await upsert([job('1')], day1);
    await db.update(jobs).set({ closedAt: day1 });

    await expect(upsert([job('1')], day2)).resolves.toEqual({
      new: 0,
      updated: 1,
      unchanged: 0,
    });
    expect((await rows())[0].closedAt).toBeNull();
  });

  it('keys jobs by source: the same external id on another board is a new job', async () => {
    const [{ id: otherSource }] = await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'netlify-eu' })
      .returning({ id: sources.id });
    await upsert([job('1')], day1);

    await expect(upsert([job('1')], day1, otherSource)).resolves.toEqual({
      new: 1,
      updated: 0,
      unchanged: 0,
    });
    expect(await rows()).toHaveLength(2);
  });

  it('handles a large board in batches', async () => {
    const many = Array.from({ length: 1_200 }, (_, i) => job(String(i)));

    await expect(upsert(many, day1)).resolves.toMatchObject({ new: 1_200 });
    await expect(upsert(many, day2)).resolves.toMatchObject({
      unchanged: 1_200,
    });
    const [{ count }] = await db
      .execute<{ count: string }>(sql`SELECT count(*) FROM jobs`)
      .then((r) => r.rows);
    expect(Number(count)).toBe(1_200);
  });

  it('stores a job listed twice in one call once', async () => {
    await expect(
      upsert([job('1'), job('1', { title: 'Copy' })], day1),
    ).resolves.toEqual({ new: 1, updated: 0, unchanged: 0 });
    expect(await rows()).toHaveLength(1);
  });

  it('rolls back the whole run when one row fails', async () => {
    await upsert([job('1')], day1);

    await expect(
      upsert(
        [job('2'), job('3', { applyUrl: null as unknown as string })],
        day2,
      ),
    ).rejects.toThrow();
    expect(await rows()).toHaveLength(1);
  });
});
