import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    // Not the zone of the app (Europe/Warsaw), so code that reads the
    // machine's zone instead of INGEST_TZ fails here, not only on CI (UTC)
    env: { TZ: 'America/New_York' },
  },
});
