import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  ingestRuns,
  jobSnapshots,
  jobs,
  sources,
} from '../db/schema.js';
import { JobsRepository } from '../ingestion/jobs.repository.js';
import type { NormalizedJob } from '../ingestion/normalize-job.js';
import { FeedRepository } from './feed.repository.js';

// The version of a posting I applied to, kept when the posting changes after
describe('The version I applied to (database)', () => {
  let db: Db;
  let pool: Pool;
  let feed: FeedRepository;
  let ingest: JobsRepository;
  let companyId: number;
  let sourceId: number;

  const posting = (overrides: Partial<NormalizedJob> = {}): NormalizedJob => ({
    externalId: '1',
    title: 'Forward Deployed Engineer',
    descriptionText: 'Salary 20-25k.\n\nRequired: Python.',
    applyUrl: 'https://board/1',
    locationRaw: 'Remote · EU',
    postedAt: null,
    contentHash: 'v1',
    companyName: null,
    expiresAt: null,
    applicants: null,
    ...overrides,
  });
  const sync = async (job: NormalizedJob, seenAt: Date) => {
    const [run] = await db
      .insert(ingestRuns)
      .values({ sourceId, status: 'succeeded' })
      .returning({ id: ingestRuns.id });
    await ingest.syncJobs({
      sourceId,
      companyId,
      runId: run.id,
      seenAt,
      jobs: [job],
    });
  };
  const jobId = async () => (await db.select({ id: jobs.id }).from(jobs))[0].id;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    feed = new FeedRepository(db);
    ingest = new JobsRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Northwind AI' })
      .returning({ id: companies.id });
    [{ id: sourceId }] = await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'northwind' })
      .returning({ id: sources.id });
  });

  // Around the real now: I apply between the two syncs, at the database's
  // clock, so the second sync must come after
  const DAY = 86_400_000;
  const day1 = new Date(Date.now() - DAY);
  const day2 = new Date(Date.now() + DAY);

  it('keeps the posting as it was when I applied, and shows it once the board changes it', async () => {
    await sync(posting(), day1);
    const id = await jobId();
    await feed.saveApplication(id, { status: 'applied', note: null });

    // Nothing changed yet: nothing to show
    expect((await feed.findById(id))?.appliedVersion).toBeNull();

    await sync(
      posting({
        descriptionText: 'Required: TypeScript. Nice to have: Python.',
        contentHash: 'v2',
      }),
      day2,
    );

    const job = await feed.findById(id);
    // The job itself is the current posting…
    expect(job?.descriptionText).toBe(
      'Required: TypeScript. Nice to have: Python.',
    );
    // …and the version I applied to comes with it
    expect(job?.appliedVersion).toMatchObject({
      changedAt: day2,
      title: 'Forward Deployed Engineer',
      descriptionText: 'Salary 20-25k.\n\nRequired: Python.',
      savedAt: expect.any(Date),
    });
  });

  it('shows a change from a sync that started before I applied', async () => {
    await sync(posting(), day1);
    const id = await jobId();
    await feed.saveApplication(id, { status: 'applied', note: null });

    // The radar's run began before my click, so it stamps the change earlier
    // than my snapshot; the texts still differ, and that is what counts
    await sync(posting({ title: 'Senior FDE', contentHash: 'v2' }), day1);

    expect((await feed.findById(id))?.appliedVersion).toMatchObject({
      title: 'Forward Deployed Engineer',
    });
  });

  it('keeps the first version when the status moves on, and drops it with my mark', async () => {
    await sync(posting(), day1);
    const id = await jobId();
    await feed.saveApplication(id, { status: 'applied', note: null });
    await sync(posting({ title: 'Senior FDE', contentHash: 'v2' }), day2);

    // Interview later, and applied again: the copy from the first time stays
    await feed.saveApplication(id, {
      status: 'interview',
      note: 'call Friday',
    });
    await feed.saveApplication(id, { status: 'applied', note: null });
    const [kept] = await db.select().from(jobSnapshots);
    expect(kept).toMatchObject({
      jobId: id,
      title: 'Forward Deployed Engineer',
    });

    await feed.saveApplication(id, { status: null, note: null });
    expect(await db.select().from(jobSnapshots)).toEqual([]);
  });

  it('saves nothing for other statuses', async () => {
    await sync(posting(), day1);
    const id = await jobId();
    await feed.saveApplication(id, {
      status: 'interested',
      note: 'looks good',
    });
    expect(await db.select().from(jobSnapshots)).toEqual([]);
  });

  it('moves the version with my mark to the original when a copy is linked', async () => {
    // A Himalayas copy I applied to, and then the company's own posting
    const [{ id: himalayas }] = await db
      .insert(companies)
      .values({ name: 'Himalayas' })
      .returning({ id: companies.id });
    const [{ id: search }] = await db
      .insert(sources)
      .values({ companyId: himalayas, provider: 'himalayas', boardId: 'q=fde' })
      .returning({ id: sources.id });
    const [{ id: copy }] = await db
      .insert(jobs)
      .values({
        sourceId: search,
        companyId,
        externalId: 'h1',
        title: 'Forward Deployed Engineer',
        applyUrl: 'https://himalayas.app/x',
        contentHash: 'h',
      })
      .returning({ id: jobs.id });
    await feed.saveApplication(copy, { status: 'applied', note: null });
    await sync(posting(), day1);
    const [{ id: original }] = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(eq(jobs.externalId, '1'));

    await ingest.linkDuplicates();

    const [moved] = await db.select().from(jobSnapshots);
    expect(moved.jobId).toBe(original);
    // Two texts, but the company never changed its posting: no banner
    expect((await feed.findById(original))?.appliedVersion).toBeNull();

    // Once the company edits it, what I applied to (the copy) is shown
    await sync(posting({ title: 'Senior FDE', contentHash: 'v2' }), day2);
    expect((await feed.findById(original))?.appliedVersion).toMatchObject({
      applyUrl: 'https://himalayas.app/x',
      changedAt: day2,
    });
  });
});
