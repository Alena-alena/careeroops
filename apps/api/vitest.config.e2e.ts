import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // ConfigModule validates the env when AppModule is imported, before any
    // beforeAll runs, so the URL must be set here. Real env vars win over
    // .env, so the test never depends on a local .env file. DRIZZLE is
    // replaced in the test, so nothing connects to this URL.
    env: {
      DATABASE_URL: 'postgres://test:test@localhost:5432/test',
      // No scheduled radar in tests
      INGEST_CRON: 'off',
      // No exchange rate fetch either: no network in tests
      RATES_CRON: 'off',
    },
  },
});
