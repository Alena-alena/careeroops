import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { Pool } from 'pg';
import {
  createPool,
  DbModule,
  DRIZZLE,
  PG_POOL,
  type Db,
} from './db.module.js';
import { sources } from './schema.js';

const URL = 'postgres://test:test@localhost:5432/test';

describe('DbModule', () => {
  it('provides a Drizzle client and closes the pool on shutdown', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ DATABASE_URL: URL })],
        }),
        DbModule,
      ],
    }).compile();

    const pool = moduleRef.get<Pool>(PG_POOL);
    const end = vi.spyOn(pool, 'end');

    expect(moduleRef.get(DRIZZLE)).toBeDefined();
    await moduleRef.close();
    expect(end).toHaveBeenCalledOnce();
  });

  it('maps camelCase fields to the snake_case columns the migration created', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ DATABASE_URL: URL })],
        }),
        DbModule,
      ],
    }).compile();

    // toSQL() builds the query without sending it, so no database is needed
    const { sql } = moduleRef
      .get<Db>(DRIZZLE)
      .select({ boardId: sources.boardId, createdAt: sources.createdAt })
      .from(sources)
      .toSQL();

    expect(sql).toBe('select "board_id", "created_at" from "sources"');
    await moduleRef.close();
  });

  it('logs an error on an idle client instead of crashing', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const pool = createPool(URL);

    expect(() => pool.emit('error', new Error('terminated'))).not.toThrow();
    expect(log).toHaveBeenCalledWith('Idle pg client error: terminated');

    log.mockRestore();
    await pool.end();
  });
});
