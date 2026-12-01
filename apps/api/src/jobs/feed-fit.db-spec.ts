import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { FitVerdict, Requirement } from '../ai/extraction.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  fitAssessments,
  jobMatches,
  jobs,
  profile,
  sources,
} from '../db/schema.js';
import { decodeCursor, encodeCursor, type FeedFilters } from './feed.js';
import { FeedRepository } from './feed.repository.js';

const all: FeedFilters = {
  q: undefined,
  new: false,
  closed: 'hide',
  notInterested: 'show',
  setAside: 'show',
};

const req = (
  requirement: string,
  status: Requirement['status'],
  importance: Requirement['importance'] = 'must',
): Requirement => ({
  requirement,
  importance,
  status,
  fact_ids: status === 'met' ? [1] : [],
  note: '',
});

// The feed and the AI assessment (M7): the card's summary, the Fit filter
// and facet, and "Best fit first": the rules, then the verdict, then score
describe('FeedRepository and fit assessments (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: FeedRepository;
  let companyId: number;
  let sourceId: number;

  // A job with a fit score, assessed with `verdict` unless null
  const addJob = async (
    title: string,
    score: number,
    verdict: FitVerdict | null,
    requirements: Requirement[] = [],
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
    await db.insert(jobMatches).values({
      jobId: row.id,
      profileVersion: 1,
      contentHash: title,
      matcherVersion: 2,
      score,
      skills: [],
      role: 'Frontend Engineer',
    });
    if (verdict) {
      await db.insert(fitAssessments).values({
        jobId: row.id,
        profileVersion: 1,
        contentHash: title,
        verdict,
        summary: `${title} summary`,
        coverage: 0.5,
        requirements,
        model: 'test',
        promptVersion: 'assess_fit/v1',
      });
    }
    return row.id;
  };
  const titles = async (filters: Partial<FeedFilters>) =>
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
  });

  it('gives the card the latest assessment: verdict, must-haves and the main gap', async () => {
    const id = await addJob('Frontend', 70, 'stretch', [
      req('React', 'met'),
      req('Senior level', 'partial'),
      req('GraphQL', 'missing'),
      req('Storybook', 'missing', 'nice'),
    ]);
    const [card] = await repo.feed(all, undefined, 10);
    expect(card.fit).toEqual({
      id: expect.any(Number),
      verdict: 'stretch',
      summary: 'Frontend summary',
      coverage: 0.5,
      mustMet: 1,
      mustTotal: 3,
      // A missing must-have before a partial one; nice-to-haves never
      mainGap: 'GraphQL',
      stale: false,
      myVerdict: null,
      rated: false,
    });

    // A newer assessment replaces it on the card
    await db.insert(fitAssessments).values({
      jobId: id,
      profileVersion: 1,
      contentHash: 'Frontend',
      verdict: 'ready',
      summary: 'newer',
      coverage: 1,
      requirements: [req('React', 'met'), req('Senior level', 'partial')],
      model: 'test',
      promptVersion: 'assess_fit/v1',
      createdAt: new Date(Date.now() + 1000),
    });
    const [again] = await repo.feed(all, undefined, 10);
    expect(again.fit).toMatchObject({
      verdict: 'ready',
      // No missing must-have: the partial one is the gap
      mainGap: 'Senior level',
    });
  });

  it('marks a card stale when my profile or the job changed, and has no fit before an assessment', async () => {
    await addJob('Assessed', 60, 'ready', [req('React', 'met')]);
    await addJob('Not yet', 60, null);
    const byTitle = async () =>
      Object.fromEntries(
        (await repo.feed(all, undefined, 10)).map((r) => [r.title, r.fit]),
      );
    expect((await byTitle())['Not yet']).toBeNull();
    expect((await byTitle()).Assessed).toMatchObject({ stale: false });

    await db.update(profile).set({ version: 2, fitVersion: 2 });
    expect((await byTitle()).Assessed).toMatchObject({ stale: true });

    await db.update(profile).set({ version: 1, fitVersion: 1 });
    await db
      .update(jobs)
      .set({ contentHash: 'changed' })
      .where(eq(jobs.title, 'Assessed'));
    expect((await byTitle()).Assessed).toMatchObject({ stale: true });
  });

  it('filters by verdict: Worth applying is ready and stretch, none is not assessed', async () => {
    await addJob('Ready', 50, 'ready');
    await addJob('Stretch', 50, 'stretch');
    await addJob('Not yet', 50, 'not_yet');
    await addJob('Unassessed', 50, null);

    expect(await titles({ fit: ['ready', 'stretch'] })).toEqual([
      'Ready',
      'Stretch',
    ]);
    expect(await titles({ fit: ['none'] })).toEqual(['Unassessed']);
    expect(await titles({ fit: ['not_yet', 'none'] })).toEqual([
      'Not yet',
      'Unassessed',
    ]);

    // The facet counts every verdict under the other filters, not its own
    const facets = await repo.facets({ ...all, fit: ['ready'] });
    expect(facets.fit).toEqual({ ready: 1, stretch: 1, not_yet: 1, none: 1 });
    expect(facets.matching).toBe(1);
  });

  it('sorts best fit first: past the rules, then by verdict, then score, paging through it', async () => {
    await addJob('Ready 40', 40, 'ready');
    await addJob('Stretch 90', 90, 'stretch');
    await addJob('Ready 80', 80, 'ready');
    await addJob('Not yet 99', 99, 'not_yet');
    await addJob('Unassessed 100', 100, null);
    // Assessed before a rule set it aside: after every job the rules let in
    const setAside = await addJob('Ready, set aside', 100, 'ready');
    await db
      .update(jobMatches)
      .set({ filteredBy: 'location' })
      .where(eq(jobMatches.jobId, setAside));

    const order: string[] = [];
    let after;
    for (;;) {
      const page = await repo.feed(all, after, 2, 'fit');
      order.push(...page.map((r) => r.title));
      if (page.length < 2) break;
      const last = page[page.length - 1];
      // Through the API's own cursor, as the web app pages
      after = decodeCursor(
        encodeCursor({ at: last.cursorAt, id: last.id, fit: last.fitKey }),
        'fit',
      );
    }
    expect(order).toEqual([
      'Ready 80',
      'Ready 40',
      'Stretch 90',
      'Not yet 99',
      'Unassessed 100',
      'Ready, set aside',
    ]);
  });
});
