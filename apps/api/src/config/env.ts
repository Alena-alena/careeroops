import { validateCronExpression } from 'cron';
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    hostname: z.regexes.hostname,
    error: 'must be a full postgres:// URL',
  }),
  // When the radar checks every watched source: cron, in INGEST_TZ.
  // "off" turns the schedule off (tests, a second process). The catch-up at
  // startup looks back 8 days, so it covers schedules up to weekly.
  INGEST_CRON: z
    .string()
    .default('0 7 * * *')
    .refine((v) => v === 'off' || validateCronExpression(v).valid, {
      error: 'must be a cron expression such as "0 7 * * *", or "off"',
    }),
  INGEST_TZ: z.string().default('Europe/Warsaw').refine(isTimeZone, {
    error: 'must be an IANA time zone such as Europe/Warsaw',
  }),
  // Where uploaded files (my CVs) are kept: a folder, relative to apps/api
  // unless absolute. A deploy without a lasting disk will need S3 instead.
  FILES_DIR: z.string().min(1).default('storage'),
  // The AI service (services/ai). Without a token the API runs, and every
  // model task fails with ai_not_configured: tests and CI need no AI
  AI_URL: z.url({ protocol: /^https?$/ }).default('http://127.0.0.1:8000'),
  AI_INTERNAL_TOKEN: z.string().min(16).optional(),
  // How long one model task may take, retry included, before it is cut off
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  // Spending cap for model calls per calendar month (UTC), in US dollars:
  // checked before every call against the call log, no top-up
  LLM_MONTHLY_BUDGET_USD: z.coerce.number().nonnegative().default(5),
  // Reading new and changed jobs: calls at a time, jobs per run (after each
  // sync), and how old a posting may be to be worth reading
  AI_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  EXTRACT_MAX_PER_RUN: z.coerce.number().int().nonnegative().default(200),
  EXTRACT_MAX_AGE_DAYS: z.coerce.number().int().positive().default(30),
  // Assessing new jobs after they are read (M7): jobs per run, 0 turns the
  // automatic run off (the button still works)
  ASSESS_MAX_PER_RUN: z.coerce.number().int().nonnegative().default(100),
  // A deployed copy (decision 011): one password for the whole app, asked
  // by the browser, since there is no login yet; unset locally
  APP_PASSWORD: z.string().min(12).optional(),
  // The built web app (apps/web/dist) when the API serves it itself, as on
  // Render; unset in development, where Vite serves it
  WEB_DIR: z.string().min(1).optional(),
  // Exchange rates for converting a posting's pay to my currency: the ECB's
  // daily list, fetched each working day after it is published (cron in
  // INGEST_TZ); "off" for tests and a second process
  RATES_URL: z
    .url({ protocol: /^https?$/ })
    .default('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'),
  RATES_CRON: z
    .string()
    .default('30 16 * * 1-5')
    .refine((v) => v === 'off' || validateCronExpression(v).valid, {
      error: 'must be a cron expression such as "30 16 * * 1-5", or "off"',
    }),
  // pino's level; silent unless asked for while tests run
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .optional(),
  // pretty: one readable line per entry (development); json: one JSON
  // object per line, for a log collector (everywhere else)
  LOG_FORMAT: z.enum(['pretty', 'json']).optional(),
});

export type Env = Omit<
  z.infer<typeof envSchema>,
  'LOG_LEVEL' | 'LOG_FORMAT'
> & {
  LOG_LEVEL: NonNullable<z.infer<typeof envSchema>['LOG_LEVEL']>;
  LOG_FORMAT: NonNullable<z.infer<typeof envSchema>['LOG_FORMAT']>;
};

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  const env = result.data;
  return {
    ...env,
    LOG_LEVEL: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    LOG_FORMAT:
      env.LOG_FORMAT ?? (env.NODE_ENV === 'development' ? 'pretty' : 'json'),
  };
}

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
