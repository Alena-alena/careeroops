import { defineConfig } from 'vitest/config';

// Tests that run real SQL against a separate test database
// (careeroops_test). They need Postgres: `pnpm db:up` first.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.db-spec.ts'],
    globalSetup: ['./test/db-global-setup.ts'],
    // One file at a time: they share one database
    fileParallelism: false,
  },
});
