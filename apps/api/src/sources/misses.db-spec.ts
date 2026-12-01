import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { companies, jobs, sources } from '../db/schema.js';
import { MissesRepository } from './misses.repository.js';

describe('MissesRepository (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: MissesRepository;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new MissesRepository(db);
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  it('keeps one row per line however it is typed, counting the checks', async () => {
    await repo.record('Vercel ', {
      status: 'unsupported',
      provider: null,
      boardId: null,
    });
    await repo.record('vercel', {
      status: 'unsupported',
      provider: null,
      boardId: null,
    });
    await repo.record('https://jobs.lever.co/plaid', {
      status: 'not_found',
      provider: 'lever',
      boardId: 'plaid',
    });
    const list = await repo.list();
    expect(list.map((m) => [m.input, m.status, m.times])).toEqual([
      ['https://jobs.lever.co/plaid', 'not_found', 1],
      ['vercel', 'unsupported', 2],
    ]);
  });

  it('forgets a line once its board is found, or when I remove it', async () => {
    await repo.record('Vercel', {
      status: 'unsupported',
      provider: null,
      boardId: null,
    });
    await repo.record('Linear', {
      status: 'unavailable',
      provider: 'ashby',
      boardId: 'linear',
    });
    await repo.clear('vercel');
    const [left] = await repo.list();
    expect(left.input).toBe('Linear');
    await expect(repo.remove(left.id)).resolves.toBe(true);
    await expect(repo.remove(left.id)).resolves.toBe(false);
    expect(await repo.list()).toEqual([]);
  });

  it('counts the open jobs a job-site search brings in from a company of that name', async () => {
    const [search] = await db
      .insert(sources)
      .values({
        companyId: (
          await db.insert(companies).values({ name: 'Himalayas' }).returning()
        )[0].id,
        provider: 'himalayas',
        boardId: 'q=frontend',
      })
      .returning();
    const [netlify] = await db
      .insert(companies)
      .values({ name: 'Netlify, Inc.' })
      .returning();
    const job = (externalId: string, closedAt: Date | null = null) => ({
      sourceId: search.id,
      companyId: netlify.id,
      externalId,
      title: 'Frontend Engineer',
      applyUrl: `https://himalayas.app/${externalId}`,
      contentHash: 'h',
      closedAt,
    });
    await db.insert(jobs).values([job('a'), job('b'), job('c', new Date())]);
    await repo.record('netlify', {
      status: 'not_found',
      provider: 'greenhouse',
      boardId: 'netlify',
    });
    await repo.record('Stripe', {
      status: 'unsupported',
      provider: null,
      boardId: null,
    });
    const list = await repo.list();
    expect(
      Object.fromEntries(list.map((m) => [m.input, m.viaSearches])),
    ).toEqual({ netlify: 2, Stripe: 0 });
  });
});
