import { eq, sql } from 'drizzle-orm';
import example from '../ai/extract-job.example.json' with { type: 'json' };
import type { JobExtraction } from '../ai/extraction.js';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import {
  applications,
  companies,
  exchangeRates,
  jobExtractions,
  jobMatches,
  jobs,
  sources,
} from '../db/schema.js';
import { FeedRepository } from '../jobs/feed.repository.js';
import type { FeedFilters } from '../jobs/feed.js';
import {
  ProfileRepository,
  type ProfileInput,
} from '../profile/profile.repository.js';
import { MatchesRepository } from './matches.repository.js';
import { MatchingService } from './matching.service.js';

const all: FeedFilters = {
  q: undefined,
  new: false,
  closed: 'hide',
  notInterested: 'show',
  setAside: 'show',
};

const input: ProfileInput = {
  currency: 'EUR',
  workModes: ['remote'],
  countries: ['Poland'],
  language: 'English',
  facts: [],
  skills: [
    { name: 'TypeScript', level: 'strong' },
    { name: 'React', level: 'some' },
  ],
  roles: [
    {
      title: 'Frontend Engineer',
      level: 'Senior',
      minSalary: null,
      targetSalary: null,
      note: null,
    },
  ],
};

describe('MatchingService (database)', () => {
  let db: Db;
  let pool: Pool;
  let profiles: ProfileRepository;
  let matches: MatchesRepository;
  let service: MatchingService;
  let feed: FeedRepository;
  let companyId: number;
  let sourceId: number;

  const addJob = async (
    externalId: string,
    values: Partial<typeof jobs.$inferInsert> = {},
  ) => {
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId,
        companyId,
        externalId,
        title: 'Frontend Engineer',
        locationRaw: 'Remote · Poland',
        descriptionText: 'TypeScript and React',
        applyUrl: 'https://example.com',
        contentHash: externalId,
        ...values,
      })
      .returning({ id: jobs.id });
    return row.id;
  };
  const matchOf = async (jobId: number) => {
    const [row] = await db
      .select()
      .from(jobMatches)
      .where(eq(jobMatches.jobId, jobId));
    return row;
  };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    profiles = new ProfileRepository(db);
    matches = new MatchesRepository(db);
    service = new MatchingService(profiles, matches);
    feed = new FeedRepository(db);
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
  });

  it('counts nothing before the profile is first saved', async () => {
    await addJob('a');
    await service.refresh();
    expect(await db.select().from(jobMatches)).toEqual([]);
  });

  it('counts every job against the saved profile', async () => {
    const fits = await addJob('fits');
    const us = await addJob('us', { locationRaw: 'Remote · US only' });
    const sales = await addJob('sales', { title: 'Account Executive' });
    await profiles.save(input, 0);

    await service.refresh();

    expect(await matchOf(fits)).toMatchObject({
      profileVersion: 1,
      score: 83,
      location: 'fits',
      filteredBy: null,
    });
    expect(await matchOf(us)).toMatchObject({
      location: 'no',
      filteredBy: 'location',
    });
    expect(await matchOf(sales)).toMatchObject({
      role: null,
      filteredBy: 'role',
    });
  });

  it('keeps the jobs a rule set aside out of the feed when asked', async () => {
    const fits = await addJob('fits');
    const us = await addJob('us', { locationRaw: 'Remote · US only' });
    const sales = await addJob('sales', { title: 'Account Executive' });
    const applied = await addJob('applied', { title: 'Sales Engineer' });
    await db.insert(applications).values({ jobId: applied, status: 'applied' });
    await profiles.save(input, 0);
    await service.refresh();

    const ids = async (f: Partial<FeedFilters>) =>
      (await feed.feed({ ...all, ...f }, undefined, 10))
        .map((j) => j.id)
        .sort((a, b) => a - b);
    // A job I marked stays, whatever a rule says
    expect(await ids({ setAside: 'hide' })).toEqual(
      [fits, applied].sort((a, b) => a - b),
    );
    expect(await ids({ setAside: 'show' })).toEqual(
      [fits, us, sales, applied].sort((a, b) => a - b),
    );
    // Asking for "Outside your countries" shows them all the same
    expect(await ids({ setAside: 'hide', location: 'no' })).toEqual([us]);
  });

  it('recounts after a profile save, and leaves unchanged rows alone', async () => {
    const id = await addJob('a');
    await profiles.save(input, 0);
    await service.refresh();
    const first = await matchOf(id);

    // Nothing changed: the row is not written again
    await service.refresh();
    expect((await matchOf(id)).computedAt).toEqual(first.computedAt);

    // React raised to strong: a higher score, for version 2
    await profiles.save(
      {
        ...input,
        skills: [
          { name: 'TypeScript', level: 'strong' },
          { name: 'React', level: 'strong' },
        ],
      },
      1,
    );
    await service.refresh();
    expect(await matchOf(id)).toMatchObject({ profileVersion: 2, score: 100 });
  });

  it('recounts a job whose content changed', async () => {
    const id = await addJob('a');
    await profiles.save(input, 0);
    await service.refresh();

    await db
      .update(jobs)
      .set({ locationRaw: 'London, UK', contentHash: 'a2' })
      .where(eq(jobs.id, id));
    await service.refresh();

    expect(await matchOf(id)).toMatchObject({
      contentHash: 'a2',
      location: 'no',
    });
  });

  it('recounts with the model reading, and again when it changes', async () => {
    const id = await addJob('a');
    await profiles.save(
      {
        ...input,
        roles: [{ ...input.roles[0], minSalary: 60_000 }],
      },
      0,
    );
    await service.refresh();
    expect(await matchOf(id)).toMatchObject({
      location: 'fits',
      extractedAt: null,
      salary: null,
    });

    const read = (data: Partial<JobExtraction>) =>
      db
        .insert(jobExtractions)
        .values({
          jobId: id,
          contentHash: 'a',
          model: 'test',
          promptVersion: 'extract_job/v1',
          data: { ...(example.data as JobExtraction), ...data },
        })
        .onConflictDoUpdate({
          target: jobExtractions.jobId,
          set: {
            data: { ...(example.data as JobExtraction), ...data },
            extractedAt: sql`now()`,
          },
        });

    // Baltic citizens only, and too little pay
    await read({
      allowed_countries: [],
      allowed_regions: ['Baltics'],
      salary: { min: 2000, max: 3000, currency: 'EUR', period: 'month' },
    });
    await service.refresh();
    const first = await matchOf(id);
    expect(first).toMatchObject({ location: 'no', filteredBy: 'location' });
    expect(first.extractedAt).not.toBeNull();
    // Stored as written, per year in its own currency: nothing converted
    expect(first.salary).toMatchObject({
      currency: 'EUR',
      yearlyMin: 24_000,
      yearlyMax: 36_000,
    });

    // Counted once: a refresh with nothing new leaves the row alone, the
    // microseconds of extracted_at included
    await service.refresh();
    expect((await matchOf(id)).computedAt).toEqual(first.computedAt);

    // A new reading is counted again
    await read({ allowed_countries: ['Poland'], allowed_regions: [] });
    await service.refresh();
    expect(await matchOf(id)).toMatchObject({ location: 'fits' });

    // The feed shows it
    const [card] = await feed.feed(all, undefined, 1);
    expect(card.match).toMatchObject({ readByAi: true, belowMin: false });
  });

  describe('pay in my currency, at read time', () => {
    // A job read with this pay, my profile in `currency` with a 60k minimum
    const setUp = async (
      salary: JobExtraction['salary'],
      currency: 'EUR' | 'USD' = 'EUR',
    ) => {
      const id = await addJob('pay');
      await db.insert(jobExtractions).values({
        jobId: id,
        contentHash: 'pay',
        model: 'test',
        promptVersion: 'extract_job/v1',
        data: { ...(example.data as JobExtraction), salary },
      });
      await profiles.save(
        {
          ...input,
          currency,
          roles: [{ ...input.roles[0], minSalary: 60_000 }],
        },
        0,
      );
      await service.refresh();
    };
    const rates = (date: string, perEur: Record<string, number>) =>
      db
        .insert(exchangeRates)
        .values(
          Object.entries(perEur).map(([currency, rate]) => ({
            currency,
            perEur: rate,
            rateDate: date,
          })),
        )
        .onConflictDoUpdate({
          target: exchangeRates.currency,
          set: {
            perEur: sql`excluded.per_eur`,
            rateDate: sql`excluded.rate_date`,
          },
        });
    const card = async () => (await feed.feed(all, undefined, 1))[0].match;

    it('shows the pay as written and converts it by the latest rate', async () => {
      await setUp({
        min: 15_000,
        max: 20_000,
        currency: 'PLN',
        period: 'month',
      });
      await rates('2026-11-27', { EUR: 1, PLN: 4 });

      expect((await card())?.salary).toEqual({
        min: 15_000,
        max: 20_000,
        currency: 'PLN',
        period: 'month',
        yearlyMin: 180_000,
        yearlyMax: 240_000,
        inMyCurrency: {
          min: 45_000,
          max: 60_000,
          currency: 'EUR',
          rateDate: '2026-11-27',
        },
      });
      // Even the top is not under 60k
      expect((await card())?.belowMin).toBe(false);

      // The złoty falls: the same posting is below my minimum the next day,
      // with no recount of anything
      await rates('2026-11-28', { PLN: 4.5 });
      const next = await card();
      expect(next?.salary?.inMyCurrency).toMatchObject({
        max: Math.round(240_000 / 4.5),
        rateDate: '2026-11-28',
      });
      expect(next?.belowMin).toBe(true);
    });

    it('needs no rate for my own currency', async () => {
      await setUp({
        min: 50_000,
        max: 55_000,
        currency: 'EUR',
        period: 'year',
      });
      expect(await card()).toMatchObject({
        salary: {
          inMyCurrency: {
            min: 50_000,
            max: 55_000,
            currency: 'EUR',
            rateDate: null,
          },
        },
        belowMin: true,
      });
    });

    it('converts between two currencies through the euro', async () => {
      await setUp(
        { min: 100_000, max: null, currency: 'GBP', period: 'year' },
        'USD',
      );
      await rates('2026-11-27', { EUR: 1, GBP: 0.8, USD: 1.1 });
      expect((await card())?.salary?.inMyCurrency).toEqual({
        min: Math.round((100_000 / 0.8) * 1.1),
        max: null,
        currency: 'USD',
        rateDate: '2026-11-27',
      });
    });

    it('shows the pay as written only, when there is no rate for it', async () => {
      await setUp({ min: 100, max: 200, currency: 'UAH', period: 'hour' });
      await rates('2026-11-27', { EUR: 1, USD: 1.1 });
      const match = await card();
      expect(match?.salary).toMatchObject({ currency: 'UAH', min: 100 });
      expect(match?.salary?.inMyCurrency).toBeNull();
      expect(match?.belowMin).toBeNull();
    });
  });

  it('ignores a reading of older content', async () => {
    const id = await addJob('a');
    await db.insert(jobExtractions).values({
      jobId: id,
      contentHash: 'older',
      model: 'test',
      promptVersion: 'extract_job/v1',
      data: {
        ...(example.data as JobExtraction),
        allowed_regions: ['Baltics'],
        allowed_countries: [],
      },
    });
    await profiles.save(input, 0);
    await service.refresh();
    expect(await matchOf(id)).toMatchObject({
      location: 'fits',
      extractedAt: null,
    });
  });

  it('never replaces a row counted from a newer profile with an older one', async () => {
    const id = await addJob('a');
    await profiles.save(input, 0);
    await profiles.save(input, 1);
    await service.refresh();
    const job = {
      id,
      title: 'x',
      locationRaw: null,
      descriptionText: null,
      contentHash: 'a',
      facts: null,
      extractedAt: null,
    };

    await matches.save(1, [
      {
        job,
        match: {
          score: 1,
          location: null,
          workMode: null,
          skills: [],
          role: null,
          filteredBy: null,
          salary: null,
        },
      },
    ]);

    expect(await matchOf(id)).toMatchObject({ profileVersion: 2, score: 83 });
  });

  it('skips a job deleted while it was being counted', async () => {
    await profiles.save(input, 0);
    const job = {
      id: 999,
      title: 'x',
      locationRaw: null,
      descriptionText: null,
      contentHash: 'a',
      facts: null,
      extractedAt: null,
    };
    await matches.save(1, [
      {
        job,
        match: {
          score: 1,
          location: null,
          workMode: null,
          skills: [],
          role: null,
          filteredBy: null,
          salary: null,
        },
      },
    ]);
    expect(await db.select().from(jobMatches)).toEqual([]);
  });

  describe('in the feed', () => {
    let good: number;
    let ok: number;
    let away: number;
    let unclear: number;

    beforeEach(async () => {
      good = await addJob('good', { descriptionText: 'TypeScript' });
      ok = await addJob('ok');
      away = await addJob('away', {
        locationRaw: 'Remote · US only',
        descriptionText: 'TypeScript',
      });
      unclear = await addJob('unclear', {
        locationRaw: 'Remote',
        descriptionText: 'Go',
      });
      await profiles.save(input, 0);
      await service.refresh();
    });

    it('carries the match on each card', async () => {
      const [card] = await feed.feed(all, undefined, 1);
      expect(card.match).toEqual({
        score: 23,
        location: 'unclear',
        workMode: 'remote',
        skills: [{ name: 'Go', level: null }],
        role: 'Frontend Engineer',
        filteredBy: null,
        salary: null,
        belowMin: null,
        readByAi: false,
      });
    });

    it('sorts by fit: by score, jobs a rule set aside last, and pages through it', async () => {
      const first = await feed.feed(all, undefined, 2, 'fit');
      expect(first.map((r) => r.id)).toEqual([good, ok]);
      const last = first[1];
      const rest = await feed.feed(
        all,
        { at: last.cursorAt, id: last.id, fit: last.fitKey },
        5,
        'fit',
      );
      // The US job scores above the unclear one, but a rule set it aside
      expect(rest.map((r) => r.id)).toEqual([unclear, away]);
    });

    it('filters by the location label and counts each label', async () => {
      const rows = await feed.feed({ ...all, location: 'fits' }, undefined, 10);
      expect(rows.map((r) => r.id).toSorted((a, b) => a - b)).toEqual(
        [good, ok].toSorted((a, b) => a - b),
      );
      // The location facet ignores its own filter
      const facets = await feed.facets({ ...all, location: 'fits' });
      expect(facets.locations).toEqual({ fits: 2, unclear: 1, no: 1 });
      expect(facets.matching).toBe(2);
    });
  });
});
