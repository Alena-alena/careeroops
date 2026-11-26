import {
  BadGatewayException,
  ConflictException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { companies, ingestRuns, jobs, sources } from '../db/schema.js';
import { AdapterRegistry } from '../sources/adapters/adapter-registry.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type SourceAdapter,
} from '../sources/adapters/source-adapter.js';
import { SourcesRepository } from '../sources/sources.repository.js';
import { JobsRepository } from './jobs.repository.js';
import { RunsRepository } from './runs.repository.js';
import { SyncService } from './sync.service.js';

const boardJob = (id: string, title = `Engineer ${id}`): AdapterJob => ({
  externalId: id,
  title,
  applyUrl: `https://job-boards.greenhouse.io/netlify/jobs/${id}`,
  locationRaw: 'Remote',
  postedAt: new Date('2026-11-01T00:00:00Z'),
  contentHtml: `<p>About job ${id}</p>`,
});

// Real repositories and a real database; only the job board is faked
describe('SyncService.syncSource (database)', () => {
  let db: Db;
  let pool: Pool;
  let service: SyncService;
  let sourcesRepo: SourcesRepository;
  let sourceId: number;
  const fetchJobs = vi.fn<SourceAdapter['fetchJobs']>();

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    sourcesRepo = new SourcesRepository(db);
    const adapters = new AdapterRegistry([
      { provider: 'greenhouse', getBoard: vi.fn(), fetchJobs },
    ]);
    service = new SyncService(
      sourcesRepo,
      adapters,
      new JobsRepository(db),
      new RunsRepository(db),
    );
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    fetchJobs.mockReset();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await resetTestDb(db);
    const [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Netlify' })
      .returning({ id: companies.id });
    [{ id: sourceId }] = await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'netlify' })
      .returning({ id: sources.id });
  });
  afterEach(() => vi.restoreAllMocks());

  const runs = () => db.select().from(ingestRuns).orderBy(asc(ingestRuns.id));
  const jobRows = () => db.select().from(jobs).orderBy(asc(jobs.externalId));

  it('saves the jobs and records a succeeded run with the counts', async () => {
    fetchJobs.mockResolvedValue([boardJob('1'), boardJob('2')]);

    const run = await service.syncSource(sourceId);

    expect(run).toMatchObject({
      status: 'succeeded',
      newCount: 2,
      updatedCount: 0,
      unchangedCount: 0,
      closedCount: 0,
      error: null,
    });
    expect(run.finishedAt).toBeInstanceOf(Date);
    const saved = await jobRows();
    expect(saved.map((j) => j.title)).toEqual(['Engineer 1', 'Engineer 2']);
    expect(saved[0]).toMatchObject({
      descriptionText: 'About job 1',
      firstSeenRunId: run.id,
    });
  });

  it('two syncs in a row: the second has nothing new', async () => {
    fetchJobs.mockResolvedValue([boardJob('1'), boardJob('2')]);
    await service.syncSource(sourceId);

    await expect(service.syncSource(sourceId)).resolves.toMatchObject({
      newCount: 0,
      unchangedCount: 2,
    });
  });

  it('counts a changed job as updated and a missing one as closed', async () => {
    fetchJobs.mockResolvedValue([boardJob('1'), boardJob('2')]);
    await service.syncSource(sourceId);

    fetchJobs.mockResolvedValue([boardJob('1', 'Staff Engineer 1')]);
    await expect(service.syncSource(sourceId)).resolves.toMatchObject({
      newCount: 0,
      updatedCount: 1,
      unchangedCount: 0,
      closedCount: 1,
    });
  });

  it('answers 502, records a failed run and closes nothing when the board does not answer', async () => {
    fetchJobs.mockResolvedValue([boardJob('1')]);
    await service.syncSource(sourceId);
    fetchJobs.mockRejectedValue(new BoardUnavailableError('timeout'));

    const err = await service.syncSource(sourceId).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BadGatewayException);
    const [, failed] = await runs();
    expect(failed).toMatchObject({ status: 'failed', error: 'timeout' });
    expect((err as BadGatewayException).getResponse()).toMatchObject({
      runId: failed.id,
    });
    expect((await jobRows())[0].closedAt).toBeNull();
  });

  it('answers 422 and closes nothing when the board is gone', async () => {
    fetchJobs.mockResolvedValue([boardJob('1')]);
    await service.syncSource(sourceId);
    fetchJobs.mockResolvedValue(null);

    await expect(service.syncSource(sourceId)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect((await runs())[1]).toMatchObject({
      status: 'failed',
      error: 'The board no longer exists',
    });
    expect((await jobRows())[0].closedAt).toBeNull();
  });

  it('keeps the original error when recording the failure fails too', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(RunsRepository.prototype, 'fail').mockRejectedValue(
      new Error('connection terminated'),
    );
    fetchJobs.mockRejectedValue(new BoardUnavailableError('timeout'));

    await expect(service.syncSource(sourceId)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('refuses a second sync while one is running', async () => {
    await db.insert(ingestRuns).values({ sourceId }); // status: running

    await expect(service.syncSource(sourceId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(fetchJobs).not.toHaveBeenCalled();
  });

  it('marks runs left running by a stopped API as failed on startup, which unblocks syncing', async () => {
    await db.insert(ingestRuns).values({ sourceId });
    fetchJobs.mockResolvedValue([boardJob('1')]);

    await service.onApplicationBootstrap();

    expect((await runs())[0]).toMatchObject({ status: 'failed' });
    await expect(service.syncSource(sourceId)).resolves.toMatchObject({
      status: 'succeeded',
    });
  });

  it('refuses a paused source and a missing one', async () => {
    await db
      .update(sources)
      .set({ paused: true })
      .where(eq(sources.id, sourceId));

    await expect(service.syncSource(sourceId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.syncSource(999)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await runs()).toHaveLength(0);
  });

  it('shows the newest run of each source in the sources list', async () => {
    expect((await sourcesRepo.list())[0].lastRun).toBeNull();

    fetchJobs.mockResolvedValue([boardJob('1')]);
    await service.syncSource(sourceId);
    fetchJobs.mockResolvedValue([boardJob('1'), boardJob('2')]);
    const second = await service.syncSource(sourceId);

    expect((await sourcesRepo.list())[0].lastRun).toMatchObject({
      id: second.id,
      status: 'succeeded',
      newCount: 1,
    });
  });
});
