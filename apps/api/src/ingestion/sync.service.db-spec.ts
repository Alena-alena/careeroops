import {
  BadGatewayException,
  ConflictException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  RetryPolicy,
  type ResilienceService,
  type RetryOptions,
} from '@nestjs/resilience';
import { asc, eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { MatchesRepository } from '../matching/matches.repository.js';
import type { ExtractionService } from '../ai/extraction.service.js';
import { MatchingService } from '../matching/matching.service.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import {
  applications,
  companies,
  ingestRuns,
  jobMatches,
  jobs,
  sources,
} from '../db/schema.js';
import { AdapterRegistry } from '../sources/adapters/adapter-registry.js';
import { jobBoardPreset } from '../sources/adapters/job-board-policy.js';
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
  // The model's reading runs after the fit; its own tests are in src/ai
  const extraction = {
    refresh: vi.fn(async () => null),
  } as unknown as ExtractionService & { refresh: ReturnType<typeof vi.fn> };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    sourcesRepo = new SourcesRepository(db);
    const adapters = new AdapterRegistry([
      { provider: 'greenhouse', getBoard: vi.fn(), fetchJobs },
      { provider: 'himalayas', getBoard: vi.fn(), fetchJobs },
    ]);
    // The real retry policy of job boards, without the waits between tries
    const policy = new RetryPolicy({
      ...(jobBoardPreset.retry as RetryOptions),
      backoff: { delay: 0 },
    });
    service = new SyncService(
      sourcesRepo,
      adapters,
      new JobsRepository(db),
      new RunsRepository(db),
      new MatchingService(new ProfileRepository(db), new MatchesRepository(db)),
      extraction,
      { preset: () => policy } as unknown as ResilienceService,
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

  it('gives an aggregator search three syncs before a missing job closes', async () => {
    const [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Himalayas' })
      .returning({ id: companies.id });
    const [{ id: search }] = await db
      .insert(sources)
      .values({ companyId, provider: 'himalayas', boardId: 'q=ai' })
      .returning({ id: sources.id });

    fetchJobs.mockResolvedValue([boardJob('1'), boardJob('2')]);
    await service.syncSource(search);
    fetchJobs.mockResolvedValue([boardJob('1')]);

    // A company board would close job 2 here; the search keeps it
    await expect(service.syncSource(search)).resolves.toMatchObject({
      closedCount: 0,
    });
    await service.syncSource(search);
    // Three misses, but minutes apart: not three days, so still open
    await expect(service.syncSource(search)).resolves.toMatchObject({
      closedCount: 0,
    });
    // Last listed three days ago: the next miss closes it
    await db
      .update(jobs)
      .set({ lastSeenAt: new Date(Date.now() - 3 * 86_400_000) })
      .where(eq(jobs.externalId, '2'));
    await expect(service.syncSource(search)).resolves.toMatchObject({
      closedCount: 1,
    });
  });

  it('counts the fit of the jobs it brings in', async () => {
    await new ProfileRepository(db).save(
      {
        currency: 'EUR',
        workModes: [],
        countries: ['Poland'],
        language: 'English',
        facts: [],
        skills: [],
        roles: [],
      },
      0,
    );
    fetchJobs.mockResolvedValue([boardJob('1')]);

    await service.syncSource(sourceId);

    expect(await db.select().from(jobMatches)).toEqual([
      expect.objectContaining({ profileVersion: 1 }),
    ]);
    // Then the new jobs go to the model, in the background
    expect(extraction.refresh).toHaveBeenCalled();
  });

  it('stores only my jobs, and keeps one I marked whatever the rules say', async () => {
    const profile = (roles: string[]) => ({
      currency: 'EUR' as const,
      workModes: [],
      countries: ['Poland'],
      language: 'English',
      facts: [],
      skills: [],
      roles: roles.map((title) => ({
        title,
        level: '',
        minSalary: null,
        targetSalary: null,
        note: null,
      })),
    });
    const profiles = new ProfileRepository(db);
    await profiles.save(profile(['Frontend Engineer']), 0);
    const board = [
      boardJob('1', 'Senior Frontend Engineer'),
      boardJob('2', 'Account Executive'),
      { ...boardJob('3', 'Frontend Engineer'), locationRaw: 'Austin, TX' },
      boardJob('4', 'Data Engineer'),
    ];
    fetchJobs.mockResolvedValue(board);

    await service.syncSource(sourceId);
    expect((await jobRows()).map((j) => j.externalId)).toEqual(['1']);

    // A job of mine the rules would drop now: I marked it, so it stays open
    await db.insert(applications).values({
      jobId: (await jobRows())[0].id,
      status: 'applied',
    });
    await profiles.save(profile(['Data Engineer']), 1);
    await service.syncSource(sourceId);
    const rows = await jobRows();
    expect(rows.map((j) => [j.externalId, j.closedAt])).toEqual([
      ['1', null],
      ['4', null],
    ]);
  });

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

  it('with retry, tries a board again after a failure a later try can fix, in the same run', async () => {
    fetchJobs
      .mockRejectedValueOnce(new BoardUnavailableError('answered 503', true))
      .mockResolvedValueOnce([boardJob('1')]);

    await expect(
      service.syncSource(sourceId, { retry: true }),
    ).resolves.toMatchObject({
      status: 'succeeded',
      newCount: 1,
    });
    expect(fetchJobs).toHaveBeenCalledTimes(2);
    expect(await runs()).toHaveLength(1);
  });

  it('with retry, gives up after three tries, and never retries a failure that would repeat', async () => {
    fetchJobs.mockRejectedValue(
      new BoardUnavailableError('answered 503', true),
    );
    await expect(
      service.syncSource(sourceId, { retry: true }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(fetchJobs).toHaveBeenCalledTimes(3);

    fetchJobs.mockReset();
    fetchJobs.mockRejectedValue(
      new BoardUnavailableError('wrong shape', false),
    );
    await expect(
      service.syncSource(sourceId, { retry: true }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(fetchJobs).toHaveBeenCalledTimes(1);
  });

  it('tries once without retry ("Sync now"), so the answer comes after one timeout', async () => {
    fetchJobs.mockRejectedValue(
      new BoardUnavailableError('answered 503', true),
    );
    await expect(service.syncSource(sourceId)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(fetchJobs).toHaveBeenCalledTimes(1);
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

  it('answers 409 when the source is deleted while the sync runs', async () => {
    fetchJobs.mockImplementation(async () => {
      // The delete waits for nothing here: the sync hasn't written jobs yet,
      // so it goes through, and the sync finds its run gone at the end
      await sourcesRepo.delete(sourceId);
      return [];
    });

    await expect(service.syncSource(sourceId)).rejects.toThrow(
      'The source was deleted during the sync',
    );
    expect(await db.select().from(sources)).toHaveLength(0);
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

  it('a source deleted and added again gets back the jobs I kept, without duplicates', async () => {
    fetchJobs.mockResolvedValue([boardJob('1'), boardJob('2')]);
    await service.syncSource(sourceId);
    const [kept] = await jobRows();
    await db.insert(applications).values({ jobId: kept.id, status: 'applied' });
    await sourcesRepo.delete(sourceId);

    // Added again: a new source row for the same board and company
    const companyId = kept.companyId;
    const [{ id: again }] = await db
      .insert(sources)
      .values({ companyId, provider: 'greenhouse', boardId: 'netlify' })
      .returning({ id: sources.id });

    await expect(service.syncSource(again)).resolves.toMatchObject({
      newCount: 1, // job 2 was deleted with the old source
      updatedCount: 1, // job 1 was kept closed and is open again
      closedCount: 0,
    });
    const rows = await jobRows();
    expect(rows.map((j) => j.externalId)).toEqual(['1', '2']);
    expect(rows[0]).toMatchObject({
      id: kept.id,
      sourceId: again,
      closedAt: null,
    });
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
