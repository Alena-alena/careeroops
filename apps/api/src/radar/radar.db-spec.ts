import type { LocksStorage } from '@nestjs/locks';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { DrizzleLockStore } from './drizzle-lock-store.js';
import { RadarRepository } from './radar.repository.js';

describe('Radar storage (database)', () => {
  let db: Db;
  let pool: Pool;
  let store: DrizzleLockStore;
  let runs: RadarRepository;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    store = new DrizzleLockStore(db, {
      registerSource: () => undefined,
    } as unknown as LocksStorage);
    runs = new RadarRepository(db);
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  describe('DrizzleLockStore', () => {
    it('lets exactly one of many racing callers take a key', async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          store.acquire('radar:run', `owner-${i}`, 60_000),
        ),
      );
      expect(results.filter((r) => r.acquired)).toHaveLength(1);
    });

    it('frees the key on release, with a greater fencing token for the next holder', async () => {
      const first = await store.acquire('radar:run', 'a', 60_000);
      expect(await store.acquire('radar:run', 'b', 60_000)).toEqual({
        acquired: false,
      });

      // Only the holder can release or renew it
      expect(await store.release('radar:run', 'b')).toBe(false);
      expect(await store.renew('radar:run', 'a', 60_000)).toBe(true);
      expect(await store.release('radar:run', 'a')).toBe(true);

      const second = await store.acquire('radar:run', 'b', 60_000);
      expect(second.acquired).toBe(true);
      if (first.acquired && second.acquired) {
        expect(second.fencingToken).toBeGreaterThan(first.fencingToken);
      }
    });

    it('lets another owner take a lock its holder stopped renewing', async () => {
      await store.acquire('radar:run', 'crashed', 1);
      await new Promise((r) => setTimeout(r, 20));

      expect((await store.acquire('radar:run', 'next', 60_000)).acquired).toBe(
        true,
      );
      expect(await store.renew('radar:run', 'crashed', 60_000)).toBe(false);
    });
  });

  describe('RadarRepository', () => {
    it('records a run, finishes it, and reads the latest', async () => {
      const run = await runs.start('manual');
      expect(run).toMatchObject({ trigger: 'manual', status: 'running' });

      await runs.progress(run.id, { sourcesTotal: 3, sourcesDone: 1 });
      expect(await runs.latest()).toMatchObject({
        status: 'running',
        sourcesTotal: 3,
        sourcesDone: 1,
      });

      await runs.finish(run.id, {
        status: 'partial',
        sourcesTotal: 3,
        sourcesFailed: 1,
        newCount: 5,
        closedCount: 2,
      });

      expect(await runs.latest()).toMatchObject({
        id: run.id,
        status: 'partial',
        sourcesFailed: 1,
        finishedAt: expect.any(Date),
      });
    });

    it('counts succeeded and partial runs as completed, not failed ones', async () => {
      expect(await runs.lastCompletedStart()).toBeNull();
      const ok = await runs.start('schedule');
      await runs.finish(ok.id, {
        status: 'partial',
        sourcesTotal: 1,
        sourcesFailed: 0,
        newCount: 0,
        closedCount: 0,
      });
      const bad = await runs.start('schedule');
      await runs.finish(bad.id, {
        status: 'failed',
        sourcesTotal: 1,
        sourcesFailed: 1,
        newCount: 0,
        closedCount: 0,
      });

      expect(await runs.lastCompletedStart()).toEqual(ok.startedAt);
    });

    it('marks runs left running by a stopped process as failed', async () => {
      await runs.start('schedule');
      expect(await runs.failInterrupted()).toBe(1);
      expect(await runs.latest()).toMatchObject({ status: 'failed' });
    });
  });
});
