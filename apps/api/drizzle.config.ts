import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { defineConfig } from 'drizzle-kit';

expand(config({ path: '../../.env', quiet: true }));
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set: copy .env.example to .env');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  // camelCase in schema.ts, snake_case in Postgres; DbModule sets the same
  casing: 'snake_case',
  dbCredentials: { url },
});
