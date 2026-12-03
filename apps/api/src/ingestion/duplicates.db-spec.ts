import { asc, eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { applications, companies, jobs, sources } from '../db/schema.js';
import type { FeedFilters } from '../jobs/feed.js';
import { FeedRepository } from '../jobs/feed.repository.js';
import { JobsRepository } from './jobs.repository.js';

const all: FeedFilters = {
  q: undefined,
  new: false,
  closed: 'include',
  notInterested: 'show',
  setAside: 'show',
};

// One job, one card: an aggregator's copy of a job the radar also has from
// the company's own board
describe('Duplicates across sources (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: JobsRepository;
  let feed: FeedRepository;
  let board: number;
  let searchA: number;
  let searchB: number;
  let netlify: number;
  let netlifyInc: number;

  const addJob = async (
    sourceId: number,
    companyId: number,
    title: string,
    applyUrl: string,
  ) => {
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId,
        companyId,
        externalId: `${sourceId}-${title}-${applyUrl}`,
        title,
        applyUrl,
        contentHash: 'h',
      })
      .returning({ id: jobs.id });
    return row.id;
  };
  const links = async () =>
    db
      .select({ id: jobs.id, duplicateOfId: jobs.duplicateOfId })
      .from(jobs)
      .orderBy(asc(jobs.id));

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new JobsRepository(db);
    feed = new FeedRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    let himalayas: number;
    [{ id: netlify }, { id: netlifyInc }, { id: himalayas }] = await db
      .insert(companies)
      .values([
        { name: 'Netlify' },
        // How the aggregator names the same employer
        { name: 'Netlify, Inc.' },
        { name: 'Himalayas' },
      ])
      .returning({ id: companies.id });
    [{ id: board }, { id: searchA }, { id: searchB }] = await db
      .insert(sources)
      .values([
        { companyId: netlify, provider: 'greenhouse', boardId: 'netlify' },
        { companyId: himalayas, provider: 'himalayas', boardId: 'q=a' },
        { companyId: himalayas, provider: 'himalayas', boardId: 'q=b' },
      ])
      .returning({ id: sources.id });
  });

  it('reduces names and titles to the same match key', async () => {
    const [{ key }] = await db
      .select({ key: companies.nameKey })
      .from(companies)
      .where(eq(companies.id, netlifyInc));
    expect(key).toBe('netlify');

    const id = await addJob(
      board,
      netlify,
      'Senior Engineer (Remote) – Żabka',
      'x',
    );
    const [{ titleKey }] = await db
      .select({ titleKey: jobs.titleKey })
      .from(jobs)
      .where(eq(jobs.id, id));
    // Letters of any script stay; punctuation turns into single spaces
    expect(titleKey).toBe('senior engineer remote żabka');
  });

  it('links a copy to the company’s own posting by company and title, and the feed shows one card', async () => {
    const original = await addJob(
      board,
      netlify,
      'Senior Engineer',
      'https://job-boards.greenhouse.io/netlify/jobs/1',
    );
    const copy = await addJob(
      searchA,
      netlifyInc,
      'Senior engineer',
      'https://himalayas.app/companies/netlify/jobs/senior-engineer',
    );
    const other = await addJob(
      searchA,
      netlifyInc,
      'Designer',
      'https://himalayas.app/companies/netlify/jobs/designer',
    );

    await expect(repo.linkDuplicates()).resolves.toBe(1);

    expect(await links()).toEqual([
      { id: original, duplicateOfId: null },
      { id: copy, duplicateOfId: original },
      { id: other, duplicateOfId: null },
    ]);
    const cards = await feed.feed(all, undefined, 20);
    expect(cards.map((c) => c.id)).toEqual(
      expect.arrayContaining([original, other]),
    );
    expect(cards).toHaveLength(2);
    expect((await feed.facets(all)).all).toBe(2);

    // The original's page names where else it is
    expect((await feed.findById(original))?.copies).toEqual([
      {
        provider: 'himalayas',
        applyUrl:
          'https://himalayas.app/companies/netlify/jobs/senior-engineer',
      },
    ]);
    // A closed copy is no longer offered as "also on"
    await db
      .update(jobs)
      .set({ closedAt: new Date() })
      .where(eq(jobs.id, copy));
    expect((await feed.findById(original))?.copies).toEqual([]);
    await db.update(jobs).set({ closedAt: null }).where(eq(jobs.id, copy));
    // The copy's own page points to the original
    expect((await feed.findById(copy))?.duplicateOfId).toBe(original);
    // Running it again changes nothing
    await expect(repo.linkDuplicates()).resolves.toBe(0);
  });

  it('links the second search’s copy of one job to the first, when no company posting exists', async () => {
    const link = 'https://himalayas.app/companies/netlify/jobs/senior-engineer';
    const first = await addJob(searchA, netlifyInc, 'Senior Engineer', link);
    const second = await addJob(searchB, netlifyInc, 'Senior Engineer', link);

    await repo.linkDuplicates();
    expect(await links()).toEqual([
      { id: first, duplicateOfId: null },
      { id: second, duplicateOfId: first },
    ]);

    // Once the company's own posting arrives, both point to it
    const original = await addJob(
      board,
      netlify,
      'Senior Engineer',
      'https://job-boards.greenhouse.io/netlify/jobs/1',
    );
    await repo.linkDuplicates();
    expect(await links()).toEqual([
      { id: first, duplicateOfId: original },
      { id: second, duplicateOfId: original },
      { id: original, duplicateOfId: null },
    ]);
  });

  it('moves my status and note to the original, unless it has its own', async () => {
    const original = await addJob(
      board,
      netlify,
      'Senior Engineer',
      'https://board/1',
    );
    const copy = await addJob(
      searchA,
      netlifyInc,
      'Senior Engineer',
      'https://himalayas.app/x',
    );
    await db
      .insert(applications)
      .values({ jobId: copy, status: 'applied', note: 'sent CV' });

    await repo.linkDuplicates();

    const [moved] = await db.select().from(applications);
    expect(moved).toMatchObject({
      jobId: original,
      status: 'applied',
      note: 'sent CV',
    });
    // Untouched now, the copy is hidden: one card, with my mark on it
    const cards = await feed.feed(all, undefined, 20);
    expect(cards.map((c) => c.id)).toEqual([original]);

    // A second copy I marked while the original has a mark already keeps
    // its own, and stays in the feed so the note is not lost
    const copyB = await addJob(
      searchB,
      netlifyInc,
      'Senior Engineer',
      'https://himalayas.app/y',
    );
    await db.insert(applications).values({ jobId: copyB, note: 'other note' });
    await repo.linkDuplicates();
    const visible = (await feed.feed(all, undefined, 20)).map((c) => c.id);
    expect(visible).toEqual(expect.arrayContaining([original, copyB]));
    expect(visible).toHaveLength(2);
  });

  it('shows the copy again when its original is deleted with its source', async () => {
    await addJob(board, netlify, 'Senior Engineer', 'https://board/1');
    const copy = await addJob(
      searchA,
      netlifyInc,
      'Senior Engineer',
      'https://himalayas.app/x',
    );
    await repo.linkDuplicates();

    await db.delete(jobs).where(eq(jobs.sourceId, board));

    expect(await links()).toEqual([{ id: copy, duplicateOfId: null }]);
    expect((await feed.feed(all, undefined, 20)).map((c) => c.id)).toEqual([
      copy,
    ]);
  });

  it('keeps two postings with one title apart when they are both aggregator copies', async () => {
    // One company, one title, two countries: two jobs, not one
    await addJob(
      searchA,
      netlifyInc,
      'Senior Engineer',
      'https://himalayas.app/companies/netlify/jobs/senior-engineer-pl',
    );
    await addJob(
      searchA,
      netlifyInc,
      'Senior Engineer',
      'https://himalayas.app/companies/netlify/jobs/senior-engineer-de',
    );

    await expect(repo.linkDuplicates()).resolves.toBe(0);
  });

  it('never links two jobs from company boards, even with the same title', async () => {
    const [{ id: board2 }] = await db
      .insert(sources)
      .values({ companyId: netlify, provider: 'lever', boardId: 'netlify' })
      .returning({ id: sources.id });
    await addJob(board, netlify, 'Senior Engineer', 'https://board/1');
    await addJob(board2, netlify, 'Senior Engineer', 'https://lever/1');

    await expect(repo.linkDuplicates()).resolves.toBe(0);
  });

  it('shows a copy’s applicant count on the card that hides it, and Few applicants filters by it', async () => {
    const original = await addJob(
      board,
      netlify,
      'Senior Engineer',
      'https://job-boards.greenhouse.io/netlify/jobs/1',
    );
    const copy = await addJob(
      searchA,
      netlifyInc,
      'Senior engineer',
      'https://djinni.co/jobs/1/',
    );
    const crowded = await addJob(
      searchA,
      netlifyInc,
      'Frontend',
      'https://djinni.co/jobs/2/',
    );
    const unknown = await addJob(
      searchA,
      netlifyInc,
      'Backend',
      'https://djinni.co/jobs/3/',
    );
    await db.update(jobs).set({ applicants: 12 }).where(eq(jobs.id, copy));
    await db.update(jobs).set({ applicants: 591 }).where(eq(jobs.id, crowded));
    await repo.linkDuplicates();

    const cards = await feed.feed(all, undefined, 20);
    expect(Object.fromEntries(cards.map((c) => [c.id, c.applicants]))).toEqual({
      [original]: 12,
      [crowded]: 591,
      [unknown]: null,
    });
    expect((await feed.findById(original))?.applicants).toBe(12);

    const few = { ...all, fewApplicants: true };
    const shown = await feed.feed(few, undefined, 20);
    expect(shown.map((c) => c.id)).toEqual([original]);
    // The quick filter's count ignores the filter itself
    expect((await feed.facets(few)).few).toBe(1);
    expect((await feed.facets(all)).few).toBe(1);
  });
});
