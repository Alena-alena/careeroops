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
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  return result.data;
}

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
