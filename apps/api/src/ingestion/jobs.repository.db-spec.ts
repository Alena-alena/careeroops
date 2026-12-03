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
  companyName: null,
  expiresAt: null,
  applicants: null,
  ...overrides,
});

describe('JobsRepository.syncJobs (database)', () => {
  let db: Db;
  let pool: Pool;
  let repository: JobsRepository;
  let companyId: number;
  let sourceId: number;

  const newRun = async (source = sourceId) => {
    const [run] = await db
      .insert(ingestRuns)
      // Finished: only one run per source may be running at a time
      .values({ sourceId: source, status: 'succeeded' })
      .returning({ id: ingestRuns.id });
    return run.id;
  };
  const upsert = async (
    list: NormalizedJob[],
    seenAt: Date,
    source = sourceId,
  ) =>
    repository.syncJobs({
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
      closed: 0,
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
      closed: 0,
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

    expect(result).toEqual({ new: 0, updated: 1, unchanged: 1, closed: 0 });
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
      closed: 0,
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
      closed: 0,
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
      closed: 0,
    });
    expect(await rows()).toHaveLength(2);
  });

  describe('closing after several missed syncs (an aggregator)', () => {
    const day = (n: number) => new Date(Date.UTC(2026, 10, 27 + n, 7));
    const upsertAgg = async (list: NormalizedJob[], seenAt: Date) =>
      repository.syncJobs({
        sourceId,
        companyId,
        runId: await newRun(),
        seenAt,
        jobs: list,
        closeAfterMisses: 3,
      });
    const state = async (id: string) => {
      const [row] = await db
        .select({ closedAt: jobs.closedAt, missedSyncs: jobs.missedSyncs })
        .from(jobs)
        .where(eq(jobs.externalId, id));
      return row;
    };

    it('keeps a job open through two missed syncs and closes it at the third', async () => {
      await upsertAgg([job('1'), job('2')], day(0));

      await expect(upsertAgg([job('1')], day(1))).resolves.toMatchObject({
        closed: 0,
      });
      expect(await state('2')).toEqual({ closedAt: null, missedSyncs: 1 });
      await upsertAgg([job('1')], day(2));
      expect(await state('2')).toEqual({ closedAt: null, missedSyncs: 2 });

      await expect(upsertAgg([job('1')], day(3))).resolves.toMatchObject({
        closed: 1,
      });
      expect(await state('2')).toEqual({ closedAt: day(3), missedSyncs: 3 });
    });

    it('starts counting again when the job is listed again', async () => {
      await upsertAgg([job('1'), job('2')], day(0));
      await upsertAgg([job('1')], day(1));
      await upsertAgg([job('1')], day(2));
      // Back on the list: the two misses are forgiven
      await upsertAgg([job('1'), job('2')], day(3));
      expect(await state('2')).toEqual({ closedAt: null, missedSyncs: 0 });
      await upsertAgg([job('1')], day(4));
      expect(await state('2')).toEqual({ closedAt: null, missedSyncs: 1 });
    });

    it('closes an expired job at once, even listed and with misses allowed', async () => {
      await upsertAgg([job('1'), job('2')], day(0));

      const result = await upsertAgg(
        [job('1'), job('2', { expiresAt: day(1) })],
        day(1),
      );

      expect(result.closed).toBe(1);
      expect(await state('2')).toMatchObject({ closedAt: day(1) });
    });

    it('a company board still closes at the first miss', async () => {
      await upsert([job('1'), job('2')], day(0));
      await expect(upsert([job('1')], day(1))).resolves.toMatchObject({
        closed: 1,
      });
    });
  });

  describe('an aggregator', () => {
    it('files each job under its employer, making the companies it has not seen', async () => {
      await db.insert(companies).values({ name: 'Akvelon' });
      await upsert(
        [
          job('h1', { companyName: 'Bjak' }),
          job('h2', { companyName: 'Akvelon' }),
          job('h3', { companyName: 'Bjak' }),
        ],
        day1,
      );

      const names = await db
        .select({ externalId: jobs.externalId, company: companies.name })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .orderBy(asc(jobs.externalId));
      expect(names).toEqual([
        { externalId: 'h1', company: 'Bjak' },
        { externalId: 'h2', company: 'Akvelon' },
        { externalId: 'h3', company: 'Bjak' },
      ]);
      // Bjak was made once; Akvelon was reused
      expect(await db.select().from(companies)).toHaveLength(3);
    });

    it('takes back a kept job when its search is added again', async () => {
      await upsert([job('h1', { companyName: 'Bjak' })], day1);
      // The source was deleted; the job stayed because I marked it
      await db.update(jobs).set({ sourceId: null, closedAt: day1 });
      const [{ id: again }] = await db
        .insert(sources)
        .values({ companyId, provider: 'himalayas', boardId: 'q=ai' })
        .returning({ id: sources.id });

      await upsert([job('h1', { companyName: 'Bjak' })], day2, again);

      const saved = await rows();
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ sourceId: again, closedAt: null });
    });
  });

  it('handles a large board in batches', async () => {
    const many = Array.from({ length: 1_200 }, (_, i) => job(String(i)));

    await expect(upsert(many, day1)).resolves.toMatchObject({ new: 1_200 });
    await expect(upsert(many, day2)).resolves.toMatchObject({
      unchanged: 1_200,
      closed: 0,
    });
    const [{ count }] = await db
      .execute<{ count: string }>(sql`SELECT count(*) FROM jobs`)
      .then((r) => r.rows);
    expect(Number(count)).toBe(1_200);
  });

  it('stores a job listed twice in one call once', async () => {
    await expect(
      upsert([job('1'), job('1', { title: 'Copy' })], day1),
    ).resolves.toEqual({ new: 1, updated: 0, unchanged: 0, closed: 0 });
    expect(await rows()).toHaveLength(1);
  });

  describe('closing', () => {
    const day3 = new Date('2026-11-29T07:00:00Z');

    it('closes a job the board no longer lists, once', async () => {
      await upsert([job('1'), job('2')], day1);

      await expect(upsert([job('1')], day2)).resolves.toEqual({
        new: 0,
        updated: 0,
        unchanged: 1,
        closed: 1,
      });
      const [open, gone] = await rows();
      expect(open.closedAt).toBeNull();
      expect(gone.closedAt).toEqual(day2);

      // Already closed: not counted again, and its closing date stays
      await expect(upsert([job('1')], day3)).resolves.toMatchObject({
        closed: 0,
      });
      expect((await rows())[1].closedAt).toEqual(day2);
    });

    it('closes only jobs of the source being synced', async () => {
      const [{ id: otherSource }] = await db
        .insert(sources)
        .values({ companyId, provider: 'greenhouse', boardId: 'netlify-eu' })
        .returning({ id: sources.id });
      await upsert([job('1')], day1);
      await upsert([job('9')], day1, otherSource);

      await expect(upsert([], day2)).resolves.toMatchObject({ closed: 1 });
      const other = (await rows()).find((r) => r.externalId === '9');
      expect(other?.closedAt).toBeNull();
    });

    it('closes every job for an empty list: callers must pass a real answer', async () => {
      await upsert([job('1'), job('2')], day1);

      await expect(upsert([], day2)).resolves.toMatchObject({ closed: 2 });
    });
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
