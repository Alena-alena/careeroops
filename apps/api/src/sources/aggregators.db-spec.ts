import { BadRequestException } from '@nestjs/common';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { knownAggregatorOf } from './aggregator-catalog.js';
import { AggregatorWishesRepository } from './aggregator-wishes.repository.js';
import { AggregatorsController } from './aggregators.controller.js';

// The aggregator catalog and my wishlist, against a real database
describe('Aggregators (database)', () => {
  let db: Db;
  let pool: Pool;
  let wishes: AggregatorWishesRepository;
  let controller: AggregatorsController;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    wishes = new AggregatorWishesRepository(db);
    controller = new AggregatorsController(wishes);
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  it('lists the catalog with what is on my wishlist and what I asked for', async () => {
    await controller.wish({ name: 'working nomads' });
    await controller.request({
      name: 'https://startup.jobs',
      why: 'EU startups',
    });

    const catalog = await controller.catalog();
    expect(catalog.supported).toEqual([
      'Himalayas',
      'Remotive',
      'Jobicy',
      'Remote OK',
      'Arbeitnow',
      'Workable',
      'Djinni',
    ]);
    expect(catalog.known.find((a) => a.name === 'Working Nomads')?.wished).toBe(
      true,
    );
    // A link is kept as its bare host
    expect(catalog.requests).toEqual([
      expect.objectContaining({
        name: 'startup.jobs',
        why: 'EU startups',
      }),
    ]);
    // The same site asked for again, spelled another way: still one request
    await controller.request({ name: 'www.startup.jobs/' });
    expect((await controller.catalog()).requests).toHaveLength(1);
  });

  it('keeps one wish per name, in any case, and the first reason', async () => {
    await wishes.add('request', 'Startup Jobs', 'first');
    await wishes.add('request', 'startup jobs', 'second');
    expect(await wishes.list()).toEqual([
      expect.objectContaining({ name: 'Startup Jobs', why: 'first' }),
    ]);
  });

  it('turns a request for a known aggregator into a wish for it', async () => {
    await controller.request({ name: 'https://www.workingnomads.com' });
    const catalog = await controller.catalog();
    expect(catalog.known.find((a) => a.name === 'Working Nomads')?.wished).toBe(
      true,
    );
    expect(catalog.requests).toEqual([]);
  });

  it('knows a dropped job site, with the reason it is not added', () => {
    const wwr = knownAggregatorOf(
      'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss',
    );
    expect(wwr).toMatchObject({ name: 'We Work Remotely' });
    expect(wwr?.retired).toContain('account');
    expect(wwr?.supported).toBeUndefined();
  });

  it('refuses to wish for an aggregator the catalog does not know', async () => {
    await expect(controller.wish({ name: 'Nowhere' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it.each([
    ['https://remotive.com/remote-jobs/software-dev', 'Remotive'],
    ['www.weworkremotely.com/categories/x', 'We Work Remotely'],
    ['https://workingnomads.com/jobs', 'Working Nomads'],
    ['https://jobs.lever.co/acme', null],
  ])('recognises %s as %s', (link, name) => {
    expect(knownAggregatorOf(link)?.name ?? null).toBe(name);
  });
});
