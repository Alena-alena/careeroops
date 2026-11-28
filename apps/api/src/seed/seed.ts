// pnpm --filter @careeroops/api db:seed
//
// Adds the demo job boards (demo-sources.ts) to the database in
// DATABASE_URL. Only rows: it reads no board and starts no sync, so it is
// safe next to a running API. Press "Sync all now" on Sources afterwards.
// A development tool: it runs through tsx and needs the devDependencies
// (dotenv); the copy nest build leaves in dist is not meant to be run.
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { drizzle } from 'drizzle-orm/node-postgres';
import { resolve } from 'node:path';
import { validateEnv } from '../config/env.js';
import { createPool } from '../db/db.module.js';
import * as schema from '../db/schema.js';
import { SourcesRepository } from '../sources/sources.repository.js';
import { seedDemoSources } from './demo-sources.js';

// The repo's .env, found from this file so any working directory works;
// variables already set win
expand(
  config({
    path: resolve(import.meta.dirname, '../../../../.env'),
    quiet: true,
  }),
);
const env = validateEnv(process.env);
const pool = createPool(env.DATABASE_URL);
try {
  const db = drizzle({ client: pool, schema, casing: 'snake_case' });
  const { added, existing } = await seedDemoSources(new SourcesRepository(db));
  console.log(
    added.length
      ? `Added ${added.length} demo sources: ${added.join(', ')}.`
      : 'No demo sources added.',
  );
  if (existing.length) console.log(`Already there: ${existing.join(', ')}.`);
  if (added.length) {
    console.log('Open Sources and press "Sync all now" to load their jobs.');
  }
} finally {
  await pool.end();
}
