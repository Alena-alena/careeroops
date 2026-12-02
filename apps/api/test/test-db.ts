import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import type { Db } from '../src/db/db.module.js';
import * as schema from '../src/db/schema.js';

const TEST_DB = 'careeroops_test';

// The dev database URL from the root .env with the database name swapped:
// tests never touch the data you work with
export function testDatabaseUrl(): string {
  expand(config({ path: '../../.env', quiet: true }));
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url)
    throw new Error('DATABASE_URL is not set: copy .env.example to .env');
  const parsed = new URL(url);
  if (!process.env.TEST_DATABASE_URL) parsed.pathname = `/${TEST_DB}`;
  // Tests truncate every table: never let them run against a database that
  // could hold real data, even when TEST_DATABASE_URL is set by hand
  const name = parsed.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(
      `Refusing to run database tests on "${name}": its name must end in _test`,
    );
  }
  return parsed.toString();
}

export function connectTestDb(): { db: Db; pool: Pool } {
  const pool = new Pool({ connectionString: testDatabaseUrl(), max: 2 });
  return { db: drizzle({ client: pool, schema, casing: 'snake_case' }), pool };
}

// Empties every table between tests; RESTART IDENTITY makes ids start at 1
export async function resetTestDb(db: Db): Promise<void> {
  await db.execute(
    sql`TRUNCATE jobs, ingest_runs, sources, companies, radar_runs, locks, import_batches, aggregator_wishes, profile, profile_facts, profile_skills, target_roles, cv_files, job_matches, job_extractions, llm_calls, exchange_rates, cv_suggestions, fit_assessments, fit_feedback, resume_contact, resume_emails, resumes, letters, source_misses RESTART IDENTITY CASCADE`,
  );
}
