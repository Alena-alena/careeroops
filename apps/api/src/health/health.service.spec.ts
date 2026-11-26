import { Logger } from '@nestjs/common';
import type { Db } from '../db/db.module.js';
import { HealthService } from './health.service.js';

const fakeDb = (execute: () => Promise<unknown>) =>
  ({ execute }) as unknown as Db;

describe('HealthService', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports the DB as up when select 1 succeeds', async () => {
    const service = new HealthService(
      fakeDb(() => Promise.resolve({ rows: [] })),
    );
    expect(await service.isDbUp()).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports the DB as down and logs why when the query fails', async () => {
    const service = new HealthService(
      fakeDb(() => Promise.reject(new Error('ECONNREFUSED'))),
    );
    expect(await service.isDbUp()).toBe(false);
    expect(warn).toHaveBeenCalledWith('DB check failed: ECONNREFUSED');
  });

  it('logs the driver reason, not the Drizzle wrapper message', async () => {
    const wrapped = new Error('Failed query: select 1', {
      cause: new Error('connect ECONNREFUSED 127.0.0.1:5432'),
    });
    const service = new HealthService(fakeDb(() => Promise.reject(wrapped)));

    expect(await service.isDbUp()).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      'DB check failed: connect ECONNREFUSED 127.0.0.1:5432',
    );
  });

  it('reports the DB as down when the query does not answer in time', async () => {
    vi.useFakeTimers();
    const service = new HealthService(fakeDb(() => new Promise(() => {})));

    const result = service.isDbUp();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await result).toBe(false);
    expect(warn).toHaveBeenCalledWith('DB check failed: no answer in 2000 ms');
  });
});
