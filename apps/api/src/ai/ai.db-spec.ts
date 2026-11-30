import type { ConfigService } from '@nestjs/config';
import { FitRepository } from './fit.repository.js';
import { eq, sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  jobExtractions,
  jobs,
  llmCalls,
  sources,
} from '../db/schema.js';
import { type AiClient, AiError } from './ai-client.js';
import { AiRepository } from './ai.repository.js';
import { AiService, type JobToExtract } from './ai.service.js';
import example from './extract-job.example.json' with { type: 'json' };
import type { ExtractJobResponse } from './extraction.js';

const answer = (overrides: Partial<ExtractJobResponse> = {}) =>
  ({ ...example, ...overrides }) as ExtractJobResponse;

// AiClient with a scripted extractJob
const client = (extract: AiClient['extractJob'], configured = true) =>
  ({ configured, extractJob: vi.fn(extract) }) as unknown as AiClient & {
    extractJob: ReturnType<typeof vi.fn>;
  };

const config = (values: Partial<Env> = {}) =>
  ({
    get: (key: keyof Env) =>
      ({ LLM_MONTHLY_BUDGET_USD: 5, NODE_ENV: 'test', ...values })[
        key as string
      ],
  }) as unknown as ConfigService<Env, true>;

describe('AiService (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: AiRepository;
  let job: JobToExtract;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new AiRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    const [company] = await db
      .insert(companies)
      .values({ name: 'Acme' })
      .returning();
    const [source] = await db
      .insert(sources)
      .values({
        provider: 'greenhouse',
        boardId: 'acme',
        companyId: company.id,
      })
      .returning();
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId: source.id,
        companyId: company.id,
        externalId: '1',
        title: 'Senior Frontend Engineer',
        locationRaw: 'Remote · Poland',
        descriptionText: 'React or Vue, TypeScript',
        applyUrl: 'https://example.com/1',
        contentHash: 'hash-1',
      })
      .returning();
    job = {
      id: row.id,
      title: row.title,
      locationRaw: row.locationRaw,
      descriptionText: row.descriptionText,
      contentHash: row.contentHash,
    };
  });

  const service = (c: AiClient, values: Partial<Env> = {}) =>
    new AiService(c, repo, new FitRepository(db), config(values));

  const logCost = (costUsd: number, createdAt?: Date) =>
    db.insert(llmCalls).values({
      task: 'extract_job',
      status: 'ok',
      costUsd,
      latencyMs: 1,
      ...(createdAt ? { createdAt } : {}),
    });

  it('stores the extraction and logs the call with its cost', async () => {
    const c = client(async () => answer({ model: 'gpt-x', cost_usd: 0.0004 }));
    const data = await service(c).extractJob(job);

    expect(data).toEqual(example.data);
    expect(c.extractJob).toHaveBeenCalledWith({
      title: 'Senior Frontend Engineer',
      location: 'Remote · Poland',
      text: 'React or Vue, TypeScript',
    });
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({
      task: 'extract_job',
      jobId: job.id,
      model: 'gpt-x',
      promptVersion: 'extract_job/v1',
      status: 'ok',
      inputTokens: 860,
      outputTokens: 61,
      costUsd: 0.0004,
      attempts: 1,
    });
    const [stored] = await db.select().from(jobExtractions);
    expect(stored).toMatchObject({
      jobId: job.id,
      contentHash: 'hash-1',
      model: 'gpt-x',
      promptVersion: 'extract_job/v1',
      data: example.data,
      llmCallId: call.id,
    });
  });

  it('replaces the extraction when the job is read again', async () => {
    await service(client(async () => answer())).extractJob(job);
    await db
      .update(jobs)
      .set({ contentHash: 'hash-2' })
      .where(eq(jobs.id, job.id));
    await service(
      client(async () => answer({ prompt_version: 'extract_job/v2' })),
    ).extractJob({ ...job, contentHash: 'hash-2' });

    const rows = await db.select().from(jobExtractions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      contentHash: 'hash-2',
      promptVersion: 'extract_job/v2',
    });
    expect(await db.select().from(llmCalls)).toHaveLength(2);
  });

  it('stores nothing when the job changed during the call', async () => {
    const c = client(async () => {
      await db
        .update(jobs)
        .set({ contentHash: 'hash-2' })
        .where(eq(jobs.id, job.id));
      return answer();
    });
    await service(c).extractJob(job);
    expect(await db.select().from(jobExtractions)).toHaveLength(0);
    // Paid all the same
    expect(await db.select().from(llmCalls)).toHaveLength(1);
  });

  it('logs the call alone when storing its result fails', async () => {
    const failing = new AiRepository(db);
    vi.spyOn(failing, 'saveExtraction').mockRejectedValue(
      new Error('deadlock detected'),
    );
    const c = client(async () => answer({ cost_usd: 0.0003 }));
    await expect(
      new AiService(c, failing, new FitRepository(db), config()).extractJob(
        job,
      ),
    ).rejects.toThrow('deadlock');
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({ status: 'ok', costUsd: 0.0003 });
    expect(call.error).toMatch(/^not stored: .*deadlock/);
  });

  it('logs a failed call with what it spent and stores nothing', async () => {
    const c = client(async () => {
      throw new AiError('llm_invalid_response', 'level: too short', {
        inputTokens: 1800,
        outputTokens: 240,
        costUsd: 0.0007,
        attempts: 2,
      });
    });
    await expect(service(c).extractJob(job)).rejects.toMatchObject({
      code: 'llm_invalid_response',
    });

    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({
      status: 'invalid_response',
      model: null,
      inputTokens: 1800,
      costUsd: 0.0007,
      attempts: 2,
    });
    expect(call.error).toMatch(/^llm_invalid_response: level/);
    expect(await db.select().from(jobExtractions)).toHaveLength(0);
    // It counts towards the budget
    expect(await repo.spentThisMonth()).toBeCloseTo(0.0007);
  });

  it('logs a timeout at no cost', async () => {
    const c = client(async () => {
      throw new AiError('ai_timeout', 'no answer in 60000 ms');
    });
    await expect(service(c).extractJob(job)).rejects.toMatchObject({
      code: 'ai_timeout',
    });
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({ status: 'timeout', costUsd: 0 });
  });

  it('refuses without calling once this month reached the budget', async () => {
    await logCost(3);
    await logCost(2);
    // Last month's spending doesn't count
    await logCost(100, new Date(Date.UTC(2020, 0, 15)));
    const c = client(async () => answer());

    await expect(service(c).extractJob(job)).rejects.toMatchObject({
      code: 'budget_exceeded',
    });
    expect(c.extractJob).not.toHaveBeenCalled();
    // Refused calls aren't logged: they cost nothing
    expect(await db.select().from(llmCalls)).toHaveLength(3);

    // Under the cap it calls
    await expect(
      service(c, { LLM_MONTHLY_BUDGET_USD: 5.01 }).extractJob(job),
    ).resolves.toEqual(example.data);
  });

  it('sums this month in UTC', async () => {
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    await logCost(1, monthStart);
    await logCost(10, new Date(monthStart.getTime() - 1000));
    expect(await repo.spentThisMonth()).toBe(1);
  });

  it('refuses without a token and logs nothing', async () => {
    const c = client(async () => answer(), false);
    await expect(service(c).extractJob(job)).rejects.toMatchObject({
      code: 'ai_not_configured',
    });
    expect(c.extractJob).not.toHaveBeenCalled();
    expect(await db.select().from(llmCalls)).toHaveLength(0);
  });

  it('never stores the fake provider’s placeholder in production', async () => {
    const c = client(async () => answer({ model: 'fake' }));
    await expect(
      service(c, { NODE_ENV: 'production' }).extractJob(job),
    ).rejects.toMatchObject({ code: 'ai_not_configured' });
    expect(await db.select().from(jobExtractions)).toHaveLength(0);
    // The call happened, so it is logged, with why nothing was stored
    const [call] = await db.select().from(llmCalls);
    expect(call.error).toMatch(/fake provider in production/);

    // In development it is stored, marked by its model
    await service(c).extractJob(job);
    const [stored] = await db.select().from(jobExtractions);
    expect(stored.model).toBe('fake');
  });

  it('logs the call but stores nothing for a job deleted meanwhile', async () => {
    const c = client(async () => {
      await db.delete(jobs).where(eq(jobs.id, job.id));
      return answer();
    });
    await service(c).extractJob(job);
    expect(await db.select().from(jobExtractions)).toHaveLength(0);
    const [call] = await db.select().from(llmCalls);
    // The job is gone; the cost stays
    expect(call.jobId).toBeNull();
    expect(
      (await db.execute(sql`select count(*)::int as n from llm_calls`)).rows[0],
    ).toEqual({ n: 1 });
  });
});
