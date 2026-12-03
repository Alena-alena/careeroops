import { eq, sql } from 'drizzle-orm';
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
import type { Cursor, FeedFilters } from './feed.js';
import { FeedRepository } from './feed.repository.js';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const cursorOf = (row: { cursorAt: string; id: number }): Cursor => ({
  at: row.cursorAt,
  id: row.id,
});
const all: FeedFilters = {
  q: undefined,
  new: false,
  closed: 'hide',
  notInterested: 'show',
  setAside: 'show',
};

describe('FeedRepository (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: FeedRepository;
  let acme: number;
  let beta: number;
  let sourceId: number;
  let oldRun: number;
  let lastRun: number;

  const addJob = async (
    externalId: string,
    values: Partial<typeof jobs.$inferInsert> = {},
  ) => {
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId,
        companyId: acme,
        externalId,
        title: `Job ${externalId}`,
        applyUrl: 'https://example.com',
        contentHash: externalId,
        ...values,
      })
      .returning({ id: jobs.id });
    return row.id;
  };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new FeedRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    [{ id: acme }, { id: beta }] = await db
      .insert(companies)
      .values([{ name: 'Acme' }, { name: 'Beta 100%' }])
      .returning({ id: companies.id });
    [{ id: sourceId }] = await db
      .insert(sources)
      .values({ companyId: acme, provider: 'greenhouse', boardId: 'acme' })
      .returning({ id: sources.id });
    [{ id: oldRun }, { id: lastRun }] = await db
      .insert(ingestRuns)
      .values([
        { sourceId, status: 'succeeded', startedAt: ago(3) },
        { sourceId, status: 'succeeded', startedAt: ago(1) },
      ])
      .returning({ id: ingestRuns.id });
  });

  it('pages newest first with a cursor, without gaps or repeats', async () => {
    // Two jobs share a first_seen_at: the id breaks the tie
    const same = ago(2);
    for (const [i, at] of [ago(5), same, same, ago(1), ago(4)].entries()) {
      await addJob(String(i), { firstSeenAt: at });
    }

    const seen: string[] = [];
    let after: Cursor | undefined;
    for (;;) {
      const page = await repo.feed(all, after, 2);
      seen.push(...page.map((j) => j.title));
      if (page.length < 2) break;
      after = cursorOf(page.at(-1)!);
    }

    expect(seen).toEqual(['Job 3', 'Job 2', 'Job 1', 'Job 4', 'Job 0']);
  });

  it('orders by the day a job was posted on its site, not when it was found', async () => {
    // Found today, posted 12 days ago; found yesterday, posted 2 days ago;
    // a board that says no date: the day it was found
    await addJob('old posting', { firstSeenAt: ago(0), postedAt: ago(12) });
    await addJob('recent posting', { firstSeenAt: ago(1), postedAt: ago(2) });
    await addJob('no date', { firstSeenAt: ago(5) });

    const seen: string[] = [];
    let after: Cursor | undefined;
    for (;;) {
      const page = await repo.feed(all, after, 1);
      seen.push(...page.map((j) => j.title));
      if (page.length < 1) break;
      after = cursorOf(page.at(-1)!);
    }
    expect(seen).toEqual([
      'Job recent posting',
      'Job no date',
      'Job old posting',
    ]);
  });

  it('keeps microseconds in the cursor, so rows sharing a time are not skipped', async () => {
    // Postgres keeps microseconds; a JS Date would cut .123456 to .123
    const at = sql`'2026-11-20 10:00:00.123456+00'::timestamptz`;
    for (const i of [1, 2, 3]) await addJob(String(i));
    await db.update(jobs).set({ firstSeenAt: at });

    const first = await repo.feed(all, undefined, 1);
    const rest = await repo.feed(all, cursorOf(first[0]), 10);

    expect([...first, ...rest].map((j) => j.title)).toEqual([
      'Job 3',
      'Job 2',
      'Job 1',
    ]);
  });

  it('filters by the source a job came from, its hidden copies included', async () => {
    const [{ id: search }] = await db
      .insert(sources)
      .values({ companyId: beta, provider: 'himalayas', boardId: 'q=ai' })
      .returning({ id: sources.id });
    const fromBoard = await addJob('board');
    const fromSearch = await addJob('search', {
      sourceId: search,
      companyId: beta,
    });
    // The search also found the board's job: its copy is hidden, the card
    // still counts as the search's
    await addJob('copy', { sourceId: search, duplicateOfId: fromBoard });
    const ids = async (sourceId: number) =>
      (await repo.feed({ ...all, sourceId }, undefined, 50))
        .map((j) => j.id)
        .sort((a, b) => a - b);
    expect(await ids(sourceId)).toEqual([fromBoard]);
    expect(await ids(search)).toEqual([fromBoard, fromSearch]);
  });

  it('filters by text, company, status, posted, new and closed', async () => {
    const newOne = await addJob('new', {
      title: 'Frontend Engineer',
      firstSeenRunId: lastRun,
    });
    const applied = await addJob('applied', {
      title: 'Backend Engineer',
      firstSeenRunId: oldRun,
      postedAt: ago(20),
    });
    const other = await addJob('beta', { companyId: beta, title: 'Designer' });
    const closed = await addJob('closed', { closedAt: new Date() });
    await db.insert(applications).values({ jobId: applied, status: 'applied' });

    const ids = async (f: Partial<FeedFilters>) =>
      (await repo.feed({ ...all, ...f }, undefined, 50))
        .map((j) => j.id)
        .sort((a, b) => a - b);

    expect(await ids({ q: 'frontend' })).toEqual([newOne]);
    // The company name matches too, and % is a literal character
    expect(await ids({ q: '100%' })).toEqual([other]);
    expect(await ids({ q: '%' })).toEqual([other]);
    expect(await ids({ companyId: [beta] })).toEqual([other]);
    expect(await ids({ companyId: [acme, beta] })).toHaveLength(3);
    expect(await ids({ status: 'applied' })).toEqual([applied]);
    expect(await ids({ status: 'none' })).toEqual([newOne, other]);
    // postedAt 20 days ago is outside 7d; the rest fall back to first_seen_at
    expect(await ids({ posted: '7d' })).toEqual([newOne, other]);
    expect(await ids({ new: true })).toEqual([newOne]);
    expect(await ids({ closed: 'only' })).toEqual([closed]);
    expect(await ids({ closed: 'include' })).toHaveLength(4);
    await db
      .update(applications)
      .set({ status: 'not_interested' })
      .where(eq(applications.jobId, applied));
    expect(await ids({ notInterested: 'hide' })).toEqual([newOne, other]);
    // Asking for that status shows them even when hidden by default
    expect(
      await ids({ notInterested: 'hide', status: 'not_interested' }),
    ).toEqual([applied]);
  });

  it('counts each facet under the other filters, not its own', async () => {
    const a1 = await addJob('a1', { firstSeenRunId: lastRun });
    await addJob('a2');
    await addJob('b1', { companyId: beta, firstSeenRunId: lastRun });
    await db.insert(applications).values({ jobId: a1, status: 'interested' });

    const facets = await repo.facets({ ...all, companyId: [acme], new: true });

    // Company ignores companyId, but keeps new: Acme a1, Beta b1
    expect(facets.companies).toEqual([
      { id: acme, name: 'Acme', count: 1 },
      { id: beta, name: 'Beta 100%', count: 1 },
    ]);
    // Status keeps both: only a1
    expect(facets.statuses).toEqual([{ value: 'interested', count: 1 }]);
    // New ignores new, keeps company: a1 of a1, a2
    expect(facets.new).toBe(1);
    expect(facets.posted).toEqual({ '1d': 1, '7d': 1, '30d': 1 });
    // a1 matches every filter; all three open jobs are in the feed
    expect(facets).toMatchObject({ matching: 1, all: 3 });
  });

  it('saves my status and note, keeps the first applied date, clears to no row', async () => {
    const id = await addJob('1');

    const applied = await repo.saveApplication(id, {
      status: 'applied',
      note: null,
    });
    expect(applied?.appliedAt).toBeInstanceOf(Date);

    const interview = await repo.saveApplication(id, {
      status: 'interview',
      note: 'Call on Monday',
    });
    expect(interview).toMatchObject({
      status: 'interview',
      note: 'Call on Monday',
      appliedAt: applied?.appliedAt,
    });

    expect(
      await repo.saveApplication(id, { status: null, note: null }),
    ).toBeNull();
    expect(
      await db.select().from(applications).where(eq(applications.jobId, id)),
    ).toHaveLength(0);
  });

  it('clearing the mark of a job whose source is gone deletes the job', async () => {
    const kept = await addJob('kept');
    const orphan = await addJob('orphan', {
      sourceId: null,
      closedAt: new Date(),
    });
    await db.insert(applications).values([
      { jobId: kept, note: 'x' },
      { jobId: orphan, note: 'x' },
    ]);

    await repo.saveApplication(kept, { status: null, note: null });
    await repo.saveApplication(orphan, { status: null, note: null });

    const left = await db.select({ id: jobs.id }).from(jobs);
    expect(left.map((j) => j.id)).toEqual([kept]);
  });

  it('finds one job with its text, source and application', async () => {
    const id = await addJob('1', { descriptionText: 'Build things' });
    await db.insert(applications).values({ jobId: id, note: 'Looks good' });

    expect(await repo.findById(id)).toMatchObject({
      descriptionText: 'Build things',
      company: { id: acme, name: 'Acme' },
      source: { id: sourceId, provider: 'greenhouse', boardId: 'acme' },
      application: { status: null, note: 'Looks good' },
    });
    // A job never touched has no application, not an object of nulls
    expect((await repo.findById(await addJob('2')))?.application).toBeNull();
    expect(await repo.findById(999_999)).toBeNull();
  });
});
