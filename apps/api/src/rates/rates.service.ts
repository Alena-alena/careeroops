import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { sql } from 'drizzle-orm';
import type { Env } from '../config/env.js';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { exchangeRates } from '../db/schema.js';
import { parseEcb, type Rates } from './ecb.js';

// Keeps exchange_rates at the ECB's latest: every working day after the
// ECB publishes (RATES_CRON, in INGEST_TZ), and at startup when the stored
// rates are older than a day. A failed fetch keeps the last good rates:
// pay is then converted at those, with their date shown.
@Injectable()
export class RatesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RatesService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Db,
    private readonly config: ConfigService<Env, true>,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  onApplicationBootstrap(): void {
    const cron = this.config.get('RATES_CRON', { infer: true });
    if (cron === 'off') return;
    // Registered from the validated config, like the radar
    const job = CronJob.from({
      cronTime: cron,
      timeZone: this.config.get('INGEST_TZ', { infer: true }),
      onTick: () => void this.refresh(),
    });
    this.scheduler.addCronJob('rates', job);
    job.start();
    void this.refreshIfOld();
  }

  // Fetches and stores the latest rates; never rejects. Resolves to them,
  // or null when the ECB couldn't be read
  async refresh(): Promise<Rates | null> {
    const url = this.config.get('RATES_URL', { infer: true });
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`${url} answered ${res.status}`);
      const rates = parseEcb(await res.text());
      if (!rates) throw new Error(`${url} answered something other than rates`);
      await this.save(rates);
      return rates;
    } catch (err) {
      this.logger.warn(`Exchange rates not updated: ${String(err)}`);
      return null;
    }
  }

  async save(rates: Rates): Promise<void> {
    const rows = Object.entries(rates.perEur).map(([currency, perEur]) => ({
      currency,
      perEur,
      rateDate: rates.date,
    }));
    await this.db
      .insert(exchangeRates)
      .values(rows)
      .onConflictDoUpdate({
        target: exchangeRates.currency,
        set: {
          perEur: sql`excluded.per_eur`,
          rateDate: sql`excluded.rate_date`,
          fetchedAt: sql`now()`,
        },
        // An older list never replaces a newer one
        setWhere: sql`${exchangeRates.rateDate} <= excluded.rate_date`,
      });
  }

  // Never rejects: it runs in the background at startup, where a rejection
  // nobody awaits would end the process (a database not migrated yet)
  async refreshIfOld(): Promise<void> {
    try {
      const [row] = await this.db
        .select({
          fresh: sql<boolean>`max(${exchangeRates.fetchedAt}) > now() - interval '1 day'`,
        })
        .from(exchangeRates);
      if (!row?.fresh) await this.refresh();
    } catch (err) {
      this.logger.warn(`Exchange rates not checked: ${String(err)}`);
    }
  }
}
