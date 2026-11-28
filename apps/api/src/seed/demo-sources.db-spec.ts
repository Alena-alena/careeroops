import { asc } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { sources } from '../db/schema.js';
import { SourcesRepository } from '../sources/sources.repository.js';
import { DEMO_SOURCES, seedDemoSources } from './demo-sources.js';

describe('seedDemoSources (database)', () => {
  let db: Db;
  let pool: Pool;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  it('adds every demo board once, and nothing on a second run', async () => {
    const repo = new SourcesRepository(db);

    const first = await seedDemoSources(repo);
    const second = await seedDemoSources(repo);

    expect(first.added).toHaveLength(DEMO_SOURCES.length);
    expect(second).toEqual({ added: [], existing: first.added });
    const rows = await db.select().from(sources).orderBy(asc(sources.id));
    expect(rows.map((r) => `${r.provider}/${r.boardId}`)).toEqual(
      DEMO_SOURCES.map((s) => `${s.provider}/${s.boardId}`),
    );
  });
});
