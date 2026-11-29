import type { ConfigService } from '@nestjs/config';
import type { SchedulerRegistry } from '@nestjs/schedule';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import { exchangeRates } from '../db/schema.js';
import { RatesService } from './rates.service.js';

const xml = (date: string, usd: string) =>
  `<Cube time='${date}'><Cube currency='USD' rate='${usd}'/><Cube currency='GBP' rate='0.84'/></Cube>`;

describe('RatesService (database)', () => {
  let db: Db;
  let pool: Pool;
  const fetch = vi.fn<typeof globalThis.fetch>();
  const service = () =>
    new RatesService(
      db,
      {
        get: (key: keyof Env) =>
          ({ RATES_URL: 'https://ecb.test/rates.xml', RATES_CRON: 'off' })[
            key as string
          ],
      } as unknown as ConfigService<Env, true>,
      {} as SchedulerRegistry,
    );

  beforeAll(() => ({ db, pool } = connectTestDb()));
  afterAll(() => pool.end());
  beforeEach(async () => {
    await resetTestDb(db);
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  const stored = async () =>
    Object.fromEntries(
      (await db.select().from(exchangeRates)).map((r) => [
        r.currency,
        [r.perEur, r.rateDate],
      ]),
    );

  it('stores the day’s rates, with the euro itself', async () => {
    fetch.mockResolvedValue(new Response(xml('2026-11-27', '1.0957')));
    await service().refresh();
    expect(await stored()).toEqual({
      EUR: [1, '2026-11-27'],
      USD: [1.0957, '2026-11-27'],
      GBP: [0.84, '2026-11-27'],
    });
  });

  it('replaces them with a newer day, never with an older one', async () => {
    fetch.mockResolvedValue(new Response(xml('2026-11-27', '1.09')));
    await service().refresh();
    fetch.mockResolvedValue(new Response(xml('2026-11-28', '1.10')));
    await service().refresh();
    fetch.mockResolvedValue(new Response(xml('2026-11-26', '1.08')));
    await service().refresh();
    expect((await stored()).USD).toEqual([1.1, '2026-11-28']);
  });

  it('fetches at startup only when the stored rates are a day old', async () => {
    fetch.mockResolvedValue(new Response(xml('2026-11-27', '1.09')));
    await service().refreshIfOld();
    expect(fetch).toHaveBeenCalledTimes(1);
    await service().refreshIfOld();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('never rejects at startup, even when the database fails', async () => {
    const broken = new RatesService(
      {
        select: () => {
          throw new Error('relation "exchange_rates" does not exist');
        },
      } as unknown as Db,
      { get: () => 'off' } as unknown as ConfigService<Env, true>,
      {} as SchedulerRegistry,
    );
    await expect(broken.refreshIfOld()).resolves.toBeUndefined();
  });

  it('keeps the last good rates when the ECB fails', async () => {
    fetch.mockResolvedValue(new Response(xml('2026-11-27', '1.09')));
    await service().refresh();
    fetch.mockResolvedValue(new Response('down', { status: 503 }));
    expect(await service().refresh()).toBeNull();
    fetch.mockResolvedValue(new Response('<html>maintenance</html>'));
    expect(await service().refresh()).toBeNull();
    fetch.mockRejectedValue(new TypeError('fetch failed'));
    expect(await service().refresh()).toBeNull();
    expect((await stored()).USD).toEqual([1.09, '2026-11-27']);
  });
});
