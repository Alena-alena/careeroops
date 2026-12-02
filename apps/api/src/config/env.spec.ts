import { validateEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/careeroops',
};

describe('validateEnv', () => {
  it('fills defaults for NODE_ENV and PORT', () => {
    expect(validateEnv(valid)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
    });
  });

  it('runs without the AI service, with a $5 budget and a minute per call', () => {
    expect(validateEnv(valid)).toMatchObject({
      AI_URL: 'http://127.0.0.1:8000',
      AI_TIMEOUT_MS: 60_000,
      LLM_MONTHLY_BUDGET_USD: 5,
    });
    expect(validateEnv(valid).AI_INTERNAL_TOKEN).toBeUndefined();
    expect(
      validateEnv({ ...valid, LLM_MONTHLY_BUDGET_USD: '0.5' })
        .LLM_MONTHLY_BUDGET_USD,
    ).toBe(0.5);
  });

  it('reads and assesses nothing in the background unless asked to', () => {
    // Every paid AI call is a button (decision 014)
    expect(validateEnv(valid)).toMatchObject({
      AI_CONCURRENCY: 4,
      EXTRACT_MAX_PER_RUN: 0,
      ASSESS_MAX_PER_RUN: 0,
      EXTRACT_MAX_AGE_DAYS: 30,
    });
    expect(validateEnv({ ...valid, EXTRACT_MAX_PER_RUN: '50' })).toMatchObject({
      EXTRACT_MAX_PER_RUN: 50,
    });
    expect(() => validateEnv({ ...valid, AI_CONCURRENCY: '0' })).toThrow(
      /AI_CONCURRENCY/,
    );
  });

  it('fetches the ECB rates on working days at 16:30 unless turned off', () => {
    expect(validateEnv(valid)).toMatchObject({
      RATES_CRON: '30 16 * * 1-5',
      RATES_URL:
        'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',
    });
    expect(validateEnv({ ...valid, RATES_CRON: 'off' }).RATES_CRON).toBe('off');
    expect(() => validateEnv({ ...valid, RATES_CRON: 'often' })).toThrow(
      /RATES_CRON/,
    );
  });

  it('refuses a short AI token and a negative budget', () => {
    expect(() => validateEnv({ ...valid, AI_INTERNAL_TOKEN: 'short' })).toThrow(
      /AI_INTERNAL_TOKEN/,
    );
    expect(() =>
      validateEnv({ ...valid, LLM_MONTHLY_BUDGET_USD: '-1' }),
    ).toThrow(/LLM_MONTHLY_BUDGET_USD/);
  });

  it('runs the radar at 07:00 in Warsaw unless told otherwise', () => {
    expect(validateEnv(valid)).toMatchObject({
      INGEST_CRON: '0 7 * * *',
      INGEST_TZ: 'Europe/Warsaw',
    });
    expect(validateEnv({ ...valid, INGEST_CRON: 'off' }).INGEST_CRON).toBe(
      'off',
    );
  });

  it('logs readable lines while developing, JSON elsewhere, nothing in tests', () => {
    expect(validateEnv(valid)).toMatchObject({
      LOG_LEVEL: 'info',
      LOG_FORMAT: 'pretty',
    });
    expect(validateEnv({ ...valid, NODE_ENV: 'production' })).toMatchObject({
      LOG_LEVEL: 'info',
      LOG_FORMAT: 'json',
    });
    expect(validateEnv({ ...valid, NODE_ENV: 'test' }).LOG_LEVEL).toBe(
      'silent',
    );
    expect(
      validateEnv({ ...valid, LOG_LEVEL: 'debug', LOG_FORMAT: 'json' }),
    ).toMatchObject({ LOG_LEVEL: 'debug', LOG_FORMAT: 'json' });
  });

  it.each([
    ['a cron that is not one', { INGEST_CRON: 'every morning' }, /INGEST_CRON/],
    ['an unknown time zone', { INGEST_TZ: 'Mars/Olympus' }, /INGEST_TZ/],
    ['an unknown log level', { LOG_LEVEL: 'loud' }, /LOG_LEVEL/],
  ])('rejects %s', (_, extra, message) => {
    expect(() => validateEnv({ ...valid, ...extra })).toThrow(message);
  });

  it('turns PORT from a string into a number', () => {
    expect(validateEnv({ ...valid, PORT: '4000' }).PORT).toBe(4000);
  });

  it('accepts postgresql:// as well as postgres://', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: 'postgresql://u:p@db/careeroops' }),
    ).not.toThrow();
  });

  it('fails when DATABASE_URL is missing', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it.each(['mysql://u:p@localhost/db', 'postgres://', 'not a url'])(
    'rejects DATABASE_URL %s',
    (url) => {
      expect(() => validateEnv({ DATABASE_URL: url })).toThrow(
        /DATABASE_URL: must be a full postgres:\/\/ URL/,
      );
    },
  );

  it('lists every problem at once', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(
      /PORT[\s\S]*DATABASE_URL|DATABASE_URL[\s\S]*PORT/,
    );
  });
});
