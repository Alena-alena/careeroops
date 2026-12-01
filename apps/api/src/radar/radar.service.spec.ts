import { BadGatewayException, ConflictException, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Lock, Locks } from '@nestjs/locks';
import type { SchedulerRegistry } from '@nestjs/schedule';
import type { Env } from '../config/env.js';
import type { SyncService } from '../ingestion/sync.service.js';
import type {
  SourcesRepository,
  SourceView,
} from '../sources/sources.repository.js';
import type { RadarRepository, RadarRunView } from './radar.repository.js';
import { RadarService } from './radar.service.js';

const source = (id: number, paused = false) => ({ id, paused }) as SourceView;
const run = { id: 7, trigger: 'manual', status: 'running' } as RadarRunView;

describe('RadarService', () => {
  let abort: AbortController;
  const lock = {
    get signal() {
      return abort.signal;
    },
    release: vi.fn(),
  };
  const acquire = vi.fn<Locks['acquire']>();
  const list = vi.fn<SourcesRepository['list']>();
  const syncSource = vi.fn<SyncService['syncSource']>();
  const runs = {
    start: vi.fn().mockResolvedValue(run),
    finish: vi.fn().mockResolvedValue(undefined),
    progress: vi.fn().mockResolvedValue(undefined),
    latest: vi.fn(),
    lastCompletedStart: vi.fn(),
    failInterrupted: vi.fn().mockResolvedValue(0),
  };
  const addCronJob = vi.fn();
  const config = (cron: string) =>
    ({
      get: (key: keyof Env) =>
        ({ INGEST_CRON: cron, INGEST_TZ: 'Europe/Warsaw' })[
          key as 'INGEST_CRON'
        ],
    }) as unknown as ConfigService<Env, true>;

  const service = (cron = 'off') =>
    new RadarService(
      config(cron),
      { addCronJob } as unknown as SchedulerRegistry,
      { acquire } as unknown as Locks,
      { list } as unknown as SourcesRepository,
      { syncSource } as unknown as SyncService,
      runs as unknown as RadarRepository,
    );

  // start() returns at once; the run finishes in the background
  const finished = () =>
    vi.waitFor(() => expect(runs.finish).toHaveBeenCalled());

  beforeEach(() => {
    vi.clearAllMocks();
    abort = new AbortController();
    lock.release.mockResolvedValue(undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    acquire.mockResolvedValue(lock as unknown as Lock);
    runs.start.mockResolvedValue(run);
    runs.progress.mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('reads sources just added right away, once each, without the lock', async () => {
    const synced = { id: 1, lastRun: { status: 'succeeded' } } as SourceView;
    const fresh = (id: number) =>
      ({ id, paused: false, lastRun: null }) as SourceView;
    list
      .mockResolvedValueOnce([synced, fresh(2), { ...fresh(3), paused: true }])
      .mockResolvedValueOnce([synced, fresh(4)]);
    let release!: () => void;
    syncSource
      .mockImplementationOnce(
        () => new Promise((r) => (release = () => r({} as never))),
      )
      .mockResolvedValue({} as never);
    const radar = service();
    expect(radar.syncNew()).toEqual({ started: true });
    await vi.waitFor(() =>
      expect(syncSource).toHaveBeenCalledWith(2, { retry: true }),
    );
    // Another add while it works: one more round at the end, not a second loop
    expect(radar.syncNew()).toEqual({ started: false });
    release();
    await vi.waitFor(() =>
      expect(syncSource).toHaveBeenCalledWith(4, { retry: true }),
    );
    expect(syncSource).toHaveBeenCalledTimes(2);
    expect(acquire).not.toHaveBeenCalled();
  });

  it('syncs every watched source, skips paused ones, and records the totals', async () => {
    list.mockResolvedValue([source(1), source(2, true), source(3)]);
    syncSource.mockResolvedValue({ newCount: 2, closedCount: 1 } as never);

    await expect(service().start('manual')).resolves.toBe(run);
    await finished();

    expect(syncSource.mock.calls.map(([id]) => id)).toEqual([1, 3]);
    // The radar retries boards that fail for a passing reason
    expect(syncSource).toHaveBeenCalledWith(1, { retry: true });
    expect(runs.finish).toHaveBeenCalledWith(7, {
      status: 'succeeded',
      sourcesTotal: 2,
      sourcesFailed: 0,
      newCount: 4,
      closedCount: 2,
    });
    expect(lock.release).toHaveBeenCalled();
    // "0 of 2", then after each source, for the banner's progress bar
    expect(runs.progress.mock.calls.map(([, c]) => c)).toEqual([
      { sourcesTotal: 2, sourcesDone: 0 },
      { sourcesTotal: 2, sourcesDone: 1 },
      { sourcesTotal: 2, sourcesDone: 2 },
    ]);
  });

  it('finishes the run even if writing progress fails', async () => {
    list.mockResolvedValue([source(1)]);
    syncSource.mockResolvedValue({ newCount: 1, closedCount: 0 } as never);
    runs.progress.mockRejectedValue(new Error('db hiccup'));

    await service().start('manual');
    await finished();

    expect(runs.finish).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ status: 'succeeded', newCount: 1 }),
    );
  });

  it('goes on past a failing source and calls the run partial', async () => {
    list.mockResolvedValue([source(1), source(2), source(3)]);
    syncSource
      .mockResolvedValueOnce({ newCount: 1, closedCount: 0 } as never)
      .mockRejectedValueOnce(new BadGatewayException('board down'))
      .mockResolvedValueOnce({ newCount: 1, closedCount: 0 } as never);

    await service().start('schedule');
    await finished();

    expect(syncSource).toHaveBeenCalledTimes(3);
    expect(runs.finish).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        status: 'partial',
        sourcesFailed: 1,
        newCount: 2,
      }),
    );
  });

  it('skips a source synced by hand right now, without calling it a failure', async () => {
    list.mockResolvedValue([source(1), source(2)]);
    syncSource
      .mockRejectedValueOnce(new ConflictException('already running'))
      .mockResolvedValueOnce({ newCount: 1, closedCount: 0 } as never);

    await service().start('schedule');
    await finished();

    expect(runs.finish).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        status: 'succeeded',
        sourcesTotal: 1,
        sourcesFailed: 0,
      }),
    );
  });

  it('calls a run cut short failed, so the next start catches it up', async () => {
    list.mockResolvedValue([source(1), source(2), source(3)]);
    // The app shuts down while the first source syncs
    syncSource.mockImplementationOnce(() => {
      abort.abort();
      return Promise.resolve({ newCount: 1, closedCount: 0 } as never);
    });

    await service().start('schedule');
    await finished();

    expect(syncSource).toHaveBeenCalledTimes(1);
    expect(runs.finish).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ status: 'failed', sourcesFailed: 0 }),
    );
    expect(lock.release).toHaveBeenCalled();
  });

  it('calls the run failed when every source failed', async () => {
    list.mockResolvedValue([source(1)]);
    syncSource.mockRejectedValue(new BadGatewayException('down'));

    await service().start('schedule');
    await finished();

    expect(runs.finish).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ status: 'failed' }),
    );
    expect(lock.release).toHaveBeenCalled();
  });

  it('takes the lock without waiting for "Sync all now"', async () => {
    list.mockResolvedValue([]);
    await service().start('manual');
    expect(acquire).toHaveBeenCalledWith('radar:run', { wait: undefined });
  });

  it('answers 409 without starting a run while another holds the lock', async () => {
    acquire.mockResolvedValue(null);

    await expect(service().start('manual')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(runs.start).not.toHaveBeenCalled();
  });

  describe('at startup', () => {
    it('registers the daily job and catches up a run it missed', async () => {
      list.mockResolvedValue([]);
      // The last run that got through was two days ago
      runs.lastCompletedStart.mockResolvedValue(
        new Date(Date.now() - 2 * 86_400_000),
      );

      const radar = service('0 7 * * *');
      await radar.onApplicationBootstrap();
      await finished();

      expect(addCronJob).toHaveBeenCalledWith('radar', expect.anything());
      expect(radar.nextAt()?.getTime()).toBeGreaterThan(Date.now());
      expect(runs.start).toHaveBeenCalledWith('catch_up');
      // It waits out a lock a crashed process left behind
      expect(acquire).toHaveBeenCalledWith('radar:run', { wait: '90s' });
    });

    it('does not catch up when the last run is after the last scheduled time', async () => {
      runs.lastCompletedStart.mockResolvedValue(new Date());

      await service('0 7 * * *').onApplicationBootstrap();

      expect(runs.start).not.toHaveBeenCalled();
    });

    it('schedules nothing with INGEST_CRON=off, but still fails interrupted runs', async () => {
      const radar = service('off');
      await radar.onApplicationBootstrap();
      expect(radar.nextAt()).toBeNull();

      expect(runs.failInterrupted).toHaveBeenCalled();
      expect(addCronJob).not.toHaveBeenCalled();
      expect(runs.start).not.toHaveBeenCalled();
    });
  });
});
