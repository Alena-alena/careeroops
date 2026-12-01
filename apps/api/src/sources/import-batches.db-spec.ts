import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { companies, importBatchItems, sources } from '../db/schema.js';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import type { SourceAdapter } from './adapters/source-adapter.js';
import { ImportBatchesRepository } from './import-batches.repository.js';
import { ImportBatchesService } from './import-batches.service.js';
import { SourcesRepository } from './sources.repository.js';
import type { AggregatorWishesRepository } from './aggregator-wishes.repository.js';
import type { BoardFinder } from './board-finder.js';
import { MissesRepository } from './misses.repository.js';
import { SourcesService } from './sources.service.js';

const board = (id: string) => `https://job-boards.greenhouse.io/${id}`;

// A list of links checked in the background, against a real database; only
// the job boards are faked
describe('ImportBatchesService (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: ImportBatchesRepository;
  let service: ImportBatchesService;
  const getBoard = vi.fn<SourceAdapter['getBoard']>();

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new ImportBatchesRepository(db);
    const checker = new SourcesService(
      new SourcesRepository(db),
      new AdapterRegistry([
        { provider: 'greenhouse', getBoard, fetchJobs: vi.fn() },
      ]),
      // Names and sites find no board here: no requests leave the test
      { find: vi.fn().mockResolvedValue(null) } as unknown as BoardFinder,
      { add: vi.fn() } as unknown as AggregatorWishesRepository,
      new MissesRepository(db),
    );
    service = new ImportBatchesService(repo, checker);
    service.pauseMs = 0;
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    getBoard.mockReset();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    await resetTestDb(db);
  });
  afterEach(() => vi.restoreAllMocks());

  // start() returns at once; this waits for the background check
  const finished = () =>
    vi.waitFor(async () => {
      const latest = await repo.latest();
      expect(latest?.batch.status).toBe('done');
      return latest!;
    });

  it('checks every line in the background and keeps the results in order', async () => {
    const [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Stripe' })
      .returning({ id: companies.id });
    await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'stripe' });
    getBoard.mockImplementation(async (id) =>
      id === 'gone' ? null : { name: `Company ${id}`, jobCount: 3 },
    );

    const batch = await service.start([
      board('vercel'),
      'https://stripe.com/jobs',
      board('stripe'),
      board('gone'),
      board('vercel'),
    ]);
    expect(batch).toMatchObject({ status: 'running', total: 5, done: 0 });

    const { batch: done, counts, items } = await finished();
    expect(done).toMatchObject({ done: 5, finishedAt: expect.any(Date) });
    expect(items?.map((i) => i.status)).toEqual([
      'found',
      'unsupported',
      'duplicate',
      'not_found',
      'repeat',
    ]);
    expect(items?.[4]).toMatchObject({ link: board('vercel'), sameAs: 0 });
    expect(counts).toEqual({
      found: 1,
      unsupported: 1,
      duplicate: 1,
      not_found: 1,
      repeat: 1,
    });
    // The repeated board was asked once
    expect(getBoard).toHaveBeenCalledTimes(2);
  });

  it('answers 409 while a list is being checked', async () => {
    let answer!: () => void;
    getBoard.mockReturnValue(
      new Promise((r) => {
        answer = () => r({ name: 'Slow', jobCount: 1 });
      }),
    );
    await service.start([board('slow')]);

    const second = service.start([board('other')]);
    await expect(second).rejects.toBeInstanceOf(ConflictException);
    await expect(second).rejects.toMatchObject({
      response: { code: 'import_busy' },
    });

    answer();
    await finished();
  });

  it('resumes a list cut short, checking only the lines without a result', async () => {
    getBoard.mockResolvedValue({ name: 'X', jobCount: 1 });
    // A list whose first line was checked before the API stopped
    const batch = await repo.create([board('a'), board('b'), board('c')]);
    await repo.saveResult(batch.id, 0, {
      status: 'found',
      provider: 'greenhouse',
      boardId: 'a',
      companyName: 'A',
      jobCount: 1,
    });

    service.onApplicationBootstrap();
    const { batch: done, items } = await finished();

    // Which lines were asked, not in what order: 5 are checked at once
    expect(getBoard.mock.calls.map(([id]) => id).toSorted()).toEqual([
      'b',
      'c',
    ]);
    expect(done.done).toBe(3);
    expect(items?.[0]).toMatchObject({ companyName: 'A' });
  });

  it('replaces the finished list with a new one, and closes a finished list on request', async () => {
    getBoard.mockResolvedValue({ name: 'X', jobCount: 1 });
    const first = await service.start([board('a')]);
    await finished();
    const second = await service.start([board('b')]);
    await finished();

    // The first list and its lines are gone
    expect(
      await db
        .select()
        .from(importBatchItems)
        .where(eq(importBatchItems.batchId, first.id)),
    ).toEqual([]);

    await service.remove(second.id);
    expect(await repo.latest()).toBeNull();
    await expect(service.remove(second.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
