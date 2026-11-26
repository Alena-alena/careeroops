import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { Pool } from 'pg';
import { createPool, DbModule, DRIZZLE, PG_POOL } from './db.module.js';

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
