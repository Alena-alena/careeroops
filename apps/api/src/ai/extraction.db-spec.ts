import type { ConfigService } from '@nestjs/config';
import { FitRepository } from './fit.repository.js';
import type { FitService } from './fit.service.js';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import type { MatchingService } from '../matching/matching.service.js';
import {
  companies,
  jobExtractions,
  jobMatches,
  jobs,
  llmCalls,
  sources,
} from '../db/schema.js';
import { type AiClient, AiError, type PostingInput } from './ai-client.js';
import { AiRepository } from './ai.repository.js';
import { AiService } from './ai.service.js';
import example from './extract-job.example.json' with { type: 'json' };
import type { ExtractJobResponse } from './extraction.js';
import { ExtractionService } from './extraction.service.js';
import {
  ExtractionsRepository,
  MAX_FAILURES,
} from './extractions.repository.js';

const DAY = 24 * 60 * 60 * 1000;

const settings: Partial<Env> = {
  LLM_MONTHLY_BUDGET_USD: 5,
  NODE_ENV: 'test',
  AI_CONCURRENCY: 2,
  EXTRACT_MAX_PER_RUN: 200,
  EXTRACT_MAX_AGE_DAYS: 30,
};

const config = (values: Partial<Env> = {}) =>
  ({
    get: (key: keyof Env) => ({ ...settings, ...values })[key as string],
  }) as unknown as ConfigService<Env, true>;

// The fit's startup refresh, which the startup run waits for
const fitRefresh = vi.fn(async () => undefined);
const matching = { refresh: fitRefresh } as unknown as MatchingService;

// Assessing after a run is FitService's own test (fit.db-spec.ts)
const noFit = {
  refresh: () => Promise.resolve(null),
} as unknown as FitService;

describe('ExtractionService (database)', () => {
  let db: Db;
  let pool: Pool;
  let sourceId: number;
  let companyId: number;
  // What the AI service answers, per job title
  let answer: (p: PostingInput) => Promise<ExtractJobResponse>;
  let calls: string[];

  const service = (values: Partial<Env> = {}, configured = true) => {
    const client = {
      configured,
      extractJob: async (p: PostingInput) => {
        calls.push(p.title);
        return answer(p);
      },
    } as unknown as AiClient;
    const ai = new AiService(
      client,
      new AiRepository(db),
      new FitRepository(db),
      config(values),
    );
    return new ExtractionService(
      ai,
      new ExtractionsRepository(db),
      matching,
      noFit,
      config(values),
    );
  };

  // A job past the title filter unless `match` says otherwise
  const addJob = async (
    title: string,
    values: Partial<typeof jobs.$inferInsert> = {},
    match: Partial<typeof jobMatches.$inferInsert> | null = {},
  ) => {
    const [row] = await db
      .insert(jobs)
      .values({
        sourceId,
        companyId,
        externalId: title,
        title,
        applyUrl: `https://example.com/${title}`,
        contentHash: `hash-${title}`,
        ...values,
      })
      .returning();
    if (match) {
      await db.insert(jobMatches).values({
        jobId: row.id,
        profileVersion: 1,
        contentHash: row.contentHash,
        matcherVersion: 1,
        score: 50,
        skills: [],
        role: 'Frontend Engineer',
        ...match,
      });
    }
    return row;
  };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    const [company] = await db
      .insert(companies)
      .values({ name: 'Acme' })
      .returning();
    companyId = company.id;
    const [source] = await db
      .insert(sources)
      .values({ provider: 'greenhouse', boardId: 'acme', companyId })
      .returning();
    sourceId = source.id;
    calls = [];
    answer = async () => example as ExtractJobResponse;
  });

  it('reads one job now on request, whatever its age or the rules', async () => {
    const now = Date.now();
    const aside = await addJob(
      'set aside and old',
      { firstSeenAt: new Date(now - 60 * DAY) },
      { filteredBy: 'location' },
    );
    const closed = await addJob('closed now', { closedAt: new Date() });

    await service().readOne(aside.id);
    expect(calls).toEqual(['set aside and old']);
    expect(await db.select().from(jobExtractions)).toHaveLength(1);
    await expect(service().readOne(closed.id)).rejects.toThrow(/No open job/);
  });

  it('reads only new or changed open jobs no rule set aside, newest first', async () => {
    const now = Date.now();
    await addJob('new', { postedAt: new Date(now - DAY) });
    await addJob('newest', { postedAt: new Date(now - 1000) });
    await addJob('wrong role', {}, { filteredBy: 'role' });
    // Outside my countries by its location line: not worth a reading
    await addJob(
      'far away',
      { postedAt: new Date(now - 2 * DAY) },
      {
        filteredBy: 'location',
      },
    );
    await addJob('no fit yet', {}, null);
    await addJob('fit of old content', {}, { contentHash: 'older' });
    await addJob('closed', { closedAt: new Date() });
    // Posted long ago and found now: read (13122). Found long ago: not
    await addJob('posted long ago', { postedAt: new Date(now - 100 * DAY) });
    await addJob('old', {
      postedAt: new Date(now - 40 * DAY),
      firstSeenAt: new Date(now - 31 * DAY),
    });
    const original = await addJob('original', {
      postedAt: new Date(now - 3 * DAY),
    });
    await addJob('copy', { duplicateOfId: original.id });

    const run = await service().refresh();

    expect(run).toEqual({ extracted: 4, failed: 0, stoppedBy: null });
    expect(calls.sort()).toEqual([
      'new',
      'newest',
      'original',
      'posted long ago',
    ]);
    expect(await db.select().from(jobExtractions)).toHaveLength(4);

    // Read once: the next run has nothing to do
    calls = [];
    expect(await service().refresh()).toEqual({
      extracted: 0,
      failed: 0,
      stoppedBy: null,
    });
    expect(calls).toEqual([]);
  });

  it('asks for the new readings to be assessed after every run', async () => {
    const assess = vi.spyOn(noFit, 'refresh');
    await addJob('Frontend');
    await service().refresh();
    // Even a run with nothing to read: jobs a stopped run left unassessed
    await service().refresh();
    expect(assess).toHaveBeenCalledTimes(2);
    assess.mockRestore();
  });

  it('reads a job again when its content changed', async () => {
    const job = await addJob('job');
    await service().refresh();
    await db
      .update(jobs)
      .set({ contentHash: 'hash-2', contentChangedAt: new Date() })
      .where(eq(jobs.id, job.id));
    await db
      .update(jobMatches)
      .set({ contentHash: 'hash-2' })
      .where(eq(jobMatches.jobId, job.id));

    calls = [];
    await service().refresh();
    expect(calls).toEqual(['job']);
    const [stored] = await db.select().from(jobExtractions);
    expect(stored.contentHash).toBe('hash-2');
  });

  it('takes the newest EXTRACT_MAX_PER_RUN jobs a run', async () => {
    const now = Date.now();
    for (let i = 0; i < 5; i++) {
      await addJob(`job ${i}`, { postedAt: new Date(now - i * DAY) });
    }
    await service({ EXTRACT_MAX_PER_RUN: 2 }).refresh();
    expect(calls.sort()).toEqual(['job 0', 'job 1']);
  });

  it(`gives up on a job after ${MAX_FAILURES} failed readings until it changes`, async () => {
    const job = await addJob('hard');
    await addJob('easy');
    answer = async (p) => {
      if (p.title === 'hard') {
        throw new AiError('llm_invalid_response', 'level: too short', {
          inputTokens: 10,
          outputTokens: 10,
          costUsd: 0.0001,
          attempts: 2,
        });
      }
      return example as ExtractJobResponse;
    };

    expect(await service().refresh()).toEqual({
      extracted: 1,
      failed: 1,
      stoppedBy: null,
    });
    await service().refresh();
    calls = [];
    // Two failures: left alone
    await service().refresh();
    expect(calls).toEqual([]);

    // New content: worth another try
    await db
      .update(jobs)
      .set({
        contentHash: 'hash-2',
        contentChangedAt: new Date(Date.now() + 1000),
      })
      .where(eq(jobs.id, job.id));
    await db
      .update(jobMatches)
      .set({ contentHash: 'hash-2' })
      .where(eq(jobMatches.jobId, job.id));
    await service().refresh();
    expect(calls).toEqual(['hard']);
  });

  it('stops the run when the budget is spent, and logs only the calls made', async () => {
    for (let i = 0; i < 6; i++) await addJob(`job ${i}`);
    // Each call costs the whole budget: the next check refuses
    answer = async () => ({ ...(example as ExtractJobResponse), cost_usd: 5 });

    const run = await service({ AI_CONCURRENCY: 1 }).refresh();

    expect(run).toEqual({
      extracted: 1,
      failed: 0,
      stoppedBy: 'budget_exceeded',
    });
    expect(calls).toHaveLength(1);
    expect(await db.select().from(llmCalls)).toHaveLength(1);
  });

  it('stops the run when the AI service is down instead of trying each job', async () => {
    for (let i = 0; i < 6; i++) await addJob(`job ${i}`);
    answer = async () => {
      throw new AiError('ai_unavailable', 'connection refused');
    };

    const run = await service({ AI_CONCURRENCY: 2 }).refresh();

    expect(run?.stoppedBy).toBe('ai_unavailable');
    // The calls already in flight, no more
    expect(calls.length).toBeLessThanOrEqual(2);
    // Not the job's fault: it isn't counted against it
    const again = await new ExtractionsRepository(db).stale(200, 30);
    expect(again).toHaveLength(6);
  });

  it('leaves a posting the provider always refuses after two tries, and reads the rest', async () => {
    const now = Date.now();
    // Newest: at the head of the queue every run
    await addJob('refused', { postedAt: new Date(now) });
    await addJob('fine', { postedAt: new Date(now - DAY) });
    answer = async (p) => {
      if (p.title === 'refused') {
        throw new AiError('llm_provider_error', 'content filter', {
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          attempts: 1,
        });
      }
      return example as ExtractJobResponse;
    };
    expect(await service({ AI_CONCURRENCY: 1 }).refresh()).toEqual({
      extracted: 1,
      failed: 1,
      stoppedBy: null,
    });
    await service().refresh();
    calls = [];
    await service().refresh();
    // Two strikes: no more calls, no more cost
    expect(calls).toEqual([]);
  });

  it('stops an outage after three failures, marking only those jobs', async () => {
    for (let i = 0; i < 8; i++) await addJob(`job ${i}`);
    answer = async () => {
      throw new AiError('llm_provider_error', 'rate limited', {
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        attempts: 1,
      });
    };
    const run = await service({ AI_CONCURRENCY: 1 }).refresh();
    expect(run).toEqual({
      extracted: 0,
      failed: 3,
      stoppedBy: 'llm_provider_error',
    });
    expect(calls).toHaveLength(3);
    // The other five weren't touched and are read once it's over
    expect(await new ExtractionsRepository(db).stale(200, 30)).toHaveLength(8);
  });

  it('holds a timeout against the job, and stops after three in one run', async () => {
    const now = Date.now();
    await addJob('slow', { postedAt: new Date(now) });
    for (let i = 0; i < 3; i++) {
      await addJob(`job ${i}`, { postedAt: new Date(now - (i + 1) * DAY) });
    }
    answer = async (p) => {
      if (p.title === 'slow') throw new AiError('ai_timeout', 'no answer');
      return example as ExtractJobResponse;
    };
    // One slow posting doesn't stop the others
    expect(await service({ AI_CONCURRENCY: 1 }).refresh()).toEqual({
      extracted: 3,
      failed: 1,
      stoppedBy: null,
    });
    await service().refresh();
    calls = [];
    // Two timeouts: left alone
    await service().refresh();
    expect(calls).toEqual([]);

    // Everything timing out: the service, not the jobs
    await resetTestDb(db);
    const [company] = await db
      .insert(companies)
      .values({ name: 'Acme' })
      .returning();
    companyId = company.id;
    const [source] = await db
      .insert(sources)
      .values({ provider: 'greenhouse', boardId: 'acme', companyId })
      .returning();
    sourceId = source.id;
    for (let i = 0; i < 6; i++) await addJob(`job ${i}`);
    answer = async () => {
      throw new AiError('ai_timeout', 'no answer');
    };
    calls = [];
    const run = await service({ AI_CONCURRENCY: 1 }).refresh();
    expect(run).toEqual({ extracted: 0, failed: 3, stoppedBy: 'ai_timeout' });
    expect(calls).toHaveLength(3);
  });

  it('waits for the fit at startup before reading', async () => {
    await addJob('job');
    let fitDone = false;
    const order: string[] = [];
    const slowFit = {
      refresh: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 20));
        fitDone = true;
        order.push('fit');
      }),
    } as unknown as MatchingService;
    answer = async () => {
      order.push(fitDone ? 'read after fit' : 'read before fit');
      return example as ExtractJobResponse;
    };
    const client = {
      configured: true,
      extractJob: (p: PostingInput) => answer(p),
    } as unknown as AiClient;
    const s = new ExtractionService(
      new AiService(
        client,
        new AiRepository(db),
        new FitRepository(db),
        config(),
      ),
      new ExtractionsRepository(db),
      slowFit,
      noFit,
      config(),
    );
    s.onApplicationBootstrap();
    // The fit first, then the reading, then the fit again with what it read
    await vi.waitFor(() =>
      expect(order).toEqual(['fit', 'read after fit', 'fit']),
    );
  });

  it('recounts the fit once it read something, not when it read nothing', async () => {
    const fit = fitRefresh;
    fit.mockClear();
    expect(await service().refresh()).toEqual({
      extracted: 0,
      failed: 0,
      stoppedBy: null,
    });
    expect(fit).not.toHaveBeenCalled();
    await addJob('job');
    await service().refresh();
    expect(fit).toHaveBeenCalledTimes(1);
  });

  it('still recounts the fit when the run breaks off after reading some', async () => {
    const now = Date.now();
    await addJob('first', { postedAt: new Date(now) });
    await addJob('second', { postedAt: new Date(now - DAY) });
    answer = async (p) => {
      if (p.title === 'second') throw new Error('connection lost');
      return example as ExtractJobResponse;
    };
    fitRefresh.mockClear();
    // The broken run is logged, and resolves to null
    expect(await service({ AI_CONCURRENCY: 1 }).refresh()).toBeNull();
    expect(fitRefresh).toHaveBeenCalledTimes(1);
  });

  it('does nothing without the AI service', async () => {
    await addJob('job');
    expect(await service({}, false).refresh()).toBeNull();
    expect(calls).toEqual([]);
  });

  it('runs one at a time and joins a refresh asked for while one waits', async () => {
    await addJob('job');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    answer = async () => {
      await gate;
      return example as ExtractJobResponse;
    };
    const s = service();
    const first = s.refresh();
    // Asked again before it started: the same run
    expect(s.refresh()).toBe(first);
    await vi.waitFor(() => expect(calls).toEqual(['job']));
    // Asked while it runs: one more run, after it, shared by both askers
    const second = s.refresh();
    const third = s.refresh();
    expect(third).toBe(second);
    release();
    expect(await first).toEqual({ extracted: 1, failed: 0, stoppedBy: null });
    // The job was read by then: nothing left
    expect(await second).toEqual({ extracted: 0, failed: 0, stoppedBy: null });
    expect(calls).toEqual(['job']);
  });
});
