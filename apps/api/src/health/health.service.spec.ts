import { HealthService } from './health.service.js';
import type { Db } from '../db/db.module.js';

const fakeDb = (execute: () => Promise<unknown>) => ({ execute }) as unknown as Db;

describe('HealthService', () => {
  it('reports the DB as up when select 1 succeeds', async () => {
    const service = new HealthService(fakeDb(() => Promise.resolve({ rows: [] })));
    expect(await service.isDbUp()).toBe(true);
  });

  it('reports the DB as down when the query fails', async () => {
    const service = new HealthService(fakeDb(() => Promise.reject(new Error('ECONNREFUSED'))));
    expect(await service.isDbUp()).toBe(false);
  });
});