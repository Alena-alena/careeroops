import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';
import { testDatabaseUrl } from './test-db.js';

// Runs once before the database tests: creates the test database if it is
// missing and applies the same migrations as `pnpm db:migrate`
export default async function setup(): Promise<void> {
  const url = new URL(testDatabaseUrl());
  const name = url.pathname.slice(1);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.toString() });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `Database tests need Postgres: run \`pnpm db:up\` first (${String(err)})`,
    );
  }
  const { rowCount } = await client.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [name],
  );
  // CREATE DATABASE takes no parameters, so the name is pasted in. It is
  // safe only because testDatabaseUrl() allows nothing but [a-z0-9_]...._test
  if (!rowCount) await client.query(`CREATE DATABASE "${name}"`);
  await client.end();

  const pool = new Pool({ connectionString: url.toString(), max: 1 });
  await migrate(drizzle({ client: pool, casing: 'snake_case' }), {
    migrationsFolder: './drizzle',
  });
  await pool.end();
}
