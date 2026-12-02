import type { ConfigService } from '@nestjs/config';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import { AiRepository } from '../ai/ai.repository.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  fitAssessments,
  fitFeedback,
  jobs,
  llmCalls,
  sources,
} from '../db/schema.js';
import { MIN_RATED, StatsService } from './stats.service.js';
import { StatsRepository } from './stats.repository.js';

const config = {
  get: () => 5,
} as unknown as ConfigService<Env, true>;

describe('AI stats (database)', () => {
  let db: Db;
  let pool: Pool;
  let service: StatsService;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    service = new StatsService(
      new StatsRepository(db),
      new AiRepository(db),
      config,
    );
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  const setup = async () => {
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
    const job = async (title: string) =>
      (
        await db
          .insert(jobs)
          .values({
            sourceId: source.id,
            companyId: company.id,
            externalId: title,
            title,
            applyUrl: 'https://example.com',
            contentHash: title,
          })
          .returning()
      )[0];
    const assess = async (
      jobId: number,
      verdict: 'ready' | 'stretch' | 'not_yet',
      createdAt = new Date(),
    ) =>
      (
        await db
          .insert(fitAssessments)
          .values({
            jobId,
            profileVersion: 1,
            contentHash: 'x',
            verdict,
            summary: 's',
            requirements: [],
            model: 'm',
            promptVersion: 'assess_fit/v1',
            createdAt,
          })
          .returning()
      )[0];
    return { job, assess };
  };

  it('is empty, not broken, before anything is assessed or called', async () => {
    const stats = await service.ai('/nonexistent');
    expect(stats.agreement).toMatchObject({
      rated: 0,
      rate: null,
      reliable: false,
      minRated: MIN_RATED,
      disagreements: [],
      verdicts: { ready: 0, stretch: 0, not_yet: 0 },
    });
    expect(stats.cost).toEqual({
      budgetUsd: 5,
      spentThisMonthUsd: 0,
      byTask: [],
      byDay: [],
    });
    expect(stats.reading).toBeNull();
  });

  it('counts agreement, lists disagreements newest first, and the latest verdict per job', async () => {
    const { job, assess } = await setup();
    const a = await job('Frontend');
    const b = await job('Backend');
    // Job a was re-assessed: its latest verdict is ready
    await assess(a.id, 'not_yet', new Date(Date.now() - 60_000));
    const aLatest = await assess(a.id, 'ready');
    const bOnly = await assess(b.id, 'stretch');
    await db.insert(fitFeedback).values([
      { assessmentId: aLatest.id, agree: true },
      {
        assessmentId: bOnly.id,
        agree: false,
        myVerdict: 'not_yet',
        comment: 'Needs Go',
      },
    ]);

    const { agreement } = await service.ai('/nonexistent');
    expect(agreement).toMatchObject({
      rated: 2,
      agreed: 1,
      rate: 0.5,
      reliable: false,
      verdicts: { ready: 1, stretch: 1, not_yet: 0 },
      disagreements: [
        {
          jobId: b.id,
          title: 'Backend',
          company: 'Acme',
          aiVerdict: 'stretch',
          myVerdict: 'not_yet',
          comment: 'Needs Go',
          promptVersion: 'assess_fit/v1',
        },
      ],
    });
  });

  it('sums cost by task, this month and all time, failed calls included', async () => {
    const lastYear = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
    await db.insert(llmCalls).values([
      { task: 'extract_job', status: 'ok', costUsd: 0.001, latencyMs: 1 },
      { task: 'extract_job', status: 'ok', costUsd: 0.003, latencyMs: 1 },
      {
        task: 'assess_fit',
        status: 'bad_response',
        costUsd: 0.002,
        latencyMs: 1,
      },
      {
        task: 'assess_fit',
        status: 'ok',
        costUsd: 0.004,
        latencyMs: 1,
        createdAt: lastYear,
      },
    ]);
    const { cost } = await service.ai('/nonexistent');
    expect(cost.spentThisMonthUsd).toBeCloseTo(0.006);
    expect(cost.byTask).toEqual([
      {
        task: 'assess_fit',
        calls: 2,
        failed: 1,
        costUsd: 0.006,
        monthCostUsd: 0.002,
        monthCalls: 1,
        // Only calls that answered
        avgCostUsd: 0.004,
      },
      {
        task: 'extract_job',
        calls: 2,
        failed: 0,
        costUsd: 0.004,
        monthCostUsd: 0.004,
        monthCalls: 2,
        avgCostUsd: 0.002,
      },
    ]);
    // Today, by task, the dearest first; last year's call is not this month
    expect(cost.byDay).toHaveLength(1);
    expect(cost.byDay[0].day).toBe(new Date().toISOString().slice(0, 10));
    expect(cost.byDay[0].totalUsd).toBeCloseTo(0.006);
    expect(cost.byDay[0].byTask).toEqual([
      { task: 'extract_job', calls: 2, costUsd: 0.004 },
      { task: 'assess_fit', calls: 1, costUsd: 0.002 },
    ]);
  });
});
