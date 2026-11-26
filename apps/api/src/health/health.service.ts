import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';

// connectionTimeoutMillis bounds getting a connection; this bounds the query itself
const DB_CHECK_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async isDbUp(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no answer in ${DB_CHECK_TIMEOUT_MS} ms`)),
        DB_CHECK_TIMEOUT_MS,
      );
    });

    try {
      await Promise.race([this.db.execute(sql`select 1`), timeout]);
      return true;
    } catch (err) {
      // Drizzle wraps driver errors as "Failed query: ..."; the real reason is in cause
      const cause = err instanceof Error && err.cause ? err.cause : err;
      this.logger.warn(`DB check failed: ${errorReason(cause)}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

// "localhost" resolves to IPv6 and IPv4, so a refused connection arrives as an
// AggregateError with an empty message; its code (ECONNREFUSED) is the useful part
function errorReason(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const code = (err as NodeJS.ErrnoException).code;
  return err.message || code || err.name;
}
