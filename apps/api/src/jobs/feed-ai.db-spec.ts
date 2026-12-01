import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import example from '../ai/extract-job.example.json' with { type: 'json' };
import type { JobExtraction } from '../ai/extraction.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  exchangeRates,
  jobExtractions,
  jobMatches,
  jobs,
  profile,
  profileSkills,
  sources,
  targetRoles,
} from '../db/schema.js';
import { perYear } from '../matching/salary.js';
import type { FeedFilters } from './feed.js';
import { FeedRepository } from './feed.repository.js';

const all: FeedFilters = {
  q: undefined,
  new: false,
  closed: 'hide',
  notInterested: 'show',
  setAside: 'show',
};

// The feed's filters on the model's reading (M6): role, level, work format,
// pay; and the job page's reading
describe('FeedRepository, filters on the model reading (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: FeedRepository;
  let companyId: number;
  let sourceId: number;

  // A job with a fit row and, unless `data` is null, a reading of its
  // current content
  const addJob = async (
    title: string,
    data: Partial<JobExtraction> | null,
    match: { workMode?: 'remote' | 'hybrid' | 'office' | null } = {},
  ) => {
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId,
        companyId,
        externalId: title,
        title,
        applyUrl: 'https://example.com',
        contentHash: title,
      })
      .returning({ id: jobs.id });
    const reading = data && { ...(example.data as JobExtraction), ...data };
    await db.insert(jobMatches).values({
      jobId: row.id,
      profileVersion: 1,
      contentHash: title,
      matcherVersion: 2,
      score: 50,
      skills: [],
      role: 'Frontend Engineer',
      workMode: match.workMode ?? null,
      salary: reading?.salary ? perYear(reading.salary) : null,
    });
    if (reading) {
      await db.insert(jobExtractions).values({
        jobId: row.id,
        contentHash: title,
        model: 'test',
        promptVersion: 'extract_job/v1',
        data: reading,
      });
    }
    return row.id;
  };
  const ids = async (filters: Partial<FeedFilters>) =>
    (await repo.feed({ ...all, ...filters }, undefined, 50))
      .map((r) => r.title)
      .sort();

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new FeedRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Acme' })
      .returning({ id: companies.id });
    [{ id: sourceId }] = await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'acme' })
      .returning({ id: sources.id });
    await db
      .insert(profile)
      .values({ id: 1, version: 1, fitVersion: 1, currency: 'EUR' });
    await db.insert(targetRoles).values({
      title: 'Frontend Engineer',
      level: 'Senior',
      minSalary: 60_000,
      position: 0,
    });
    await db.insert(exchangeRates).values([
      { currency: 'EUR', perEur: 1, rateDate: '2026-11-27' },
      { currency: 'PLN', perEur: 4, rateDate: '2026-11-27' },
    ]);

    await addJob(
      'front senior',
      {
        role_family: 'frontend',
        level: ['senior'],
        salary: { min: 70_000, max: 90_000, currency: 'EUR', period: 'year' },
      },
      { workMode: 'remote' },
    );
    await addJob(
      'full mid-senior',
      {
        role_family: 'fullstack',
        level: ['mid', 'senior'],
        // 120–180k PLN a year: 30–45k EUR, below 60k
        salary: { min: 10_000, max: 15_000, currency: 'PLN', period: 'month' },
      },
      { workMode: 'hybrid' },
    );
    await addJob(
      'back no pay',
      { role_family: 'backend', level: ['lead'], salary: null },
      { workMode: 'remote' },
    );
    await addJob('not read', null, { workMode: 'office' });
  });

  it('filters by role family, one or several', async () => {
    expect(await ids({ role: ['frontend'] })).toEqual(['front senior']);
    expect(await ids({ role: ['frontend', 'fullstack'] })).toEqual([
      'front senior',
      'full mid-senior',
    ]);
  });

  it('filters by level, a range counting for both its levels', async () => {
    expect(await ids({ level: ['senior'] })).toEqual([
      'front senior',
      'full mid-senior',
    ]);
    expect(await ids({ level: ['mid'] })).toEqual(['full mid-senior']);
    expect(await ids({ level: ['junior'] })).toEqual([]);
  });

  it('filters by work format', async () => {
    expect(await ids({ workMode: 'remote' })).toEqual([
      'back no pay',
      'front senior',
    ]);
  });

  it('filters by pay: stated, or not known to be below my minimum', async () => {
    expect(await ids({ pay: 'stated' })).toEqual([
      'front senior',
      'full mid-senior',
    ]);
    // Unknown pay stays: only the known-low one goes
    expect(await ids({ pay: 'not_below' })).toEqual([
      'back no pay',
      'front senior',
      'not read',
    ]);
  });

  it('never matches a reading of older content', async () => {
    const stale = await addJob('stale', { role_family: 'frontend' });
    await db
      .update(jobs)
      .set({ contentHash: 'changed' })
      .where(sql`${jobs.id} = ${stale}`);
    expect(await ids({ role: ['frontend'] })).toEqual(['front senior']);
  });

  it('counts each facet under the other filters', async () => {
    const f = await repo.facets({ ...all, workMode: 'remote' });
    // Under "remote": the frontend and the backend job
    expect(f.roles).toMatchObject({ frontend: 1, backend: 1, fullstack: 0 });
    expect(f.levels).toMatchObject({ senior: 1, lead: 1, mid: 0 });
    // Its own facet ignores it
    expect(f.workModes).toEqual({ remote: 2, hybrid: 1, office: 1 });
    expect(f.pay).toEqual({ stated: 1, notBelow: 2 });
    expect(f.read).toBe(2);
  });

  it('gives the job page the reading of the current content', async () => {
    const [first] = await repo.feed(
      { ...all, role: ['frontend'] },
      undefined,
      1,
    );
    const job = await repo.findById(first.id);
    expect(job?.reading).toMatchObject({
      model: 'test',
      promptVersion: 'extract_job/v1',
      data: { role_family: 'frontend', level: ['senior'] },
    });
    // Matched through the dictionary: Postgres finds my PostgreSQL
    await db.insert(profileSkills).values([
      { name: 'PostgreSQL', level: 'strong' },
      { name: 'TypeScript', level: 'learning' },
    ]);
    await db
      .update(jobExtractions)
      .set({
        data: {
          ...(example.data as JobExtraction),
          must_have: [['Postgres'], ['TS'], ['Elixir']],
          nice_to_have: [],
        },
      })
      .where(sql`${jobExtractions.jobId} = ${first.id}`);
    expect((await repo.findById(first.id))?.reading?.myLevels).toEqual({
      Postgres: 'strong',
      TS: 'learning',
    });
    const [unread] = await repo.feed(
      { ...all, workMode: 'office' },
      undefined,
      1,
    );
    expect((await repo.findById(unread.id))?.reading).toBeNull();
  });
});
