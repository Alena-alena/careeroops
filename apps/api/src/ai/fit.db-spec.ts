import type { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  fitAssessments,
  fitFeedback,
  jobExtractions,
  jobMatches,
  jobs,
  llmCalls,
  profile,
  profileFacts,
  sources,
  targetRoles,
} from '../db/schema.js';
import { type AiClient, AiError, type FitInput } from './ai-client.js';
import { AiRepository } from './ai.repository.js';
import { AiService } from './ai.service.js';
import fitExample from './assess-fit.example.json' with { type: 'json' };
import extractExample from './extract-job.example.json' with { type: 'json' };
import type { AssessFitResponse } from './extraction.js';
import { FitRepository, MAX_FIT_FAILURES } from './fit.repository.js';
import { FitService } from './fit.service.js';
import { FeedRepository } from '../jobs/feed.repository.js';

const settings: Partial<Env> = {
  LLM_MONTHLY_BUDGET_USD: 5,
  NODE_ENV: 'test',
  AI_CONCURRENCY: 2,
  ASSESS_MAX_PER_RUN: 100,
  EXTRACT_MAX_AGE_DAYS: 30,
};
const config = (values: Partial<Env> = {}) =>
  ({
    get: (key: keyof Env) => ({ ...settings, ...values })[key as string],
  }) as unknown as ConfigService<Env, true>;

// The shared example, citing the facts the test profile has (12 and 14)
const example = fitExample as AssessFitResponse;

describe('Assessing fit (database)', () => {
  let db: Db;
  let pool: Pool;
  let companyId: number;
  let sourceId: number;
  // What the AI service answers to each call
  let answer: (input: FitInput) => Promise<AssessFitResponse>;
  let calls: FitInput[];

  const client = (configured = true) =>
    ({
      configured,
      assessFit: async (input: FitInput) => {
        calls.push(input);
        return answer(input);
      },
    }) as unknown as AiClient;

  const service = (values: Partial<Env> = {}) => {
    const ai = new AiService(
      client(),
      new AiRepository(db),
      new FitRepository(db),
      config(values),
    );
    return new FitService(ai, new FitRepository(db), config(values));
  };

  // A job read by the model and past the fit's rules, unless told otherwise
  const addJob = async (
    title: string,
    {
      extracted = true,
      filteredBy = null,
    }: { extracted?: boolean; filteredBy?: 'location' | 'role' | null } = {},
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
      })
      .returning();
    await db.insert(jobMatches).values({
      jobId: row.id,
      profileVersion: 1,
      contentHash: row.contentHash,
      matcherVersion: 1,
      score: 60,
      skills: [],
      role: 'Frontend Engineer',
      filteredBy,
    });
    if (extracted) {
      await db.insert(jobExtractions).values({
        jobId: row.id,
        contentHash: row.contentHash,
        model: 'gpt-6-luna',
        promptVersion: 'extract_job/v2',
        data: extractExample.data as never,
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
    await db.insert(profile).values({ id: 1, version: 3, fitVersion: 3 });
    // Ids 12 and 14, as the example cites them
    await db
      .insert(profileFacts)
      .overridingSystemValue()
      .values([
        {
          id: 12,
          kind: 'role',
          text: 'Senior Frontend Engineer, Beta, 2021-2024',
          skills: ['React', 'TypeScript'],
          position: 0,
        },
        {
          id: 14,
          kind: 'project',
          text: 'Booking app in React',
          skills: ['React'],
          position: 1,
        },
      ]);
    await db
      .insert(targetRoles)
      .values({ title: 'Frontend Engineer', level: 'Senior', position: 0 });
    calls = [];
    answer = async () => example;
  });

  it('assesses new jobs once, after they are read and past the rules', async () => {
    const fits = await addJob('Frontend');
    await addJob('Not read yet', { extracted: false });
    await addJob('Wrong role', { filteredBy: 'role' });
    await addJob('Wrong place', { filteredBy: 'location' });

    await expect(service().refresh()).resolves.toEqual({
      assessed: 1,
      failed: 0,
      stoppedBy: null,
    });
    // The model saw the job's reading and my profile with its fact ids
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      title: 'Frontend',
      company: 'Acme',
      dryRun: false,
      facts: [
        expect.objectContaining({ id: 12, kind: 'role' }),
        expect.objectContaining({ id: 14 }),
      ],
      targetRoles: [{ title: 'Frontend Engineer', level: 'Senior' }],
    });

    const [stored] = await db.select().from(fitAssessments);
    expect(stored).toMatchObject({
      jobId: fits.id,
      profileVersion: 3,
      contentHash: 'hash-Frontend',
      verdict: 'stretch',
      coverage: 0.5,
      promptVersion: 'assess_fit/v1',
    });
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({ task: 'assess_fit', status: 'ok' });
    expect(stored.llmCallId).toBe(call.id);

    // Assessed already: the next run has nothing to do, even after my
    // profile changes (that only marks it stale)
    await db.update(profile).set({ version: 4, fitVersion: 4 });
    await expect(service().refresh()).resolves.toMatchObject({ assessed: 0 });
    expect(calls).toHaveLength(1);
  });

  it('refuses and logs an answer citing a fact the profile does not have', async () => {
    const job = await addJob('Frontend');
    answer = async () => ({
      ...example,
      assessment: {
        ...example.assessment!,
        requirements: [
          { ...example.assessment!.requirements[0], fact_ids: [12, 99] },
        ],
      },
    });

    await expect(service().assess(job.id)).rejects.toMatchObject({
      code: 'ai_bad_response',
      message: expect.stringContaining('99'),
    });
    expect(await db.select().from(fitAssessments)).toEqual([]);
    // Paid for, so logged with its cost; and the job's page says it failed
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({
      task: 'assess_fit',
      status: 'bad_response',
      costUsd: example.cost_usd,
      jobId: job.id,
    });
    await expect(service().view(job.id)).resolves.toMatchObject({
      status: 'error',
      error: 'ai_bad_response',
      assessment: null,
    });
  });

  it('shows a job’s assessment as none, ready, then stale for my profile or the job', async () => {
    const job = await addJob('Frontend');
    const s = service();
    await expect(s.view(job.id)).resolves.toEqual({ status: 'none' });

    await s.assess(job.id);
    await expect(s.view(job.id)).resolves.toMatchObject({
      status: 'ready',
      assessment: { verdict: 'stretch', coverage: 0.5, profileVersion: 3 },
    });

    await db.update(profile).set({ version: 4, fitVersion: 4 });
    await expect(s.view(job.id)).resolves.toMatchObject({
      status: 'stale',
      because: ['profile'],
    });

    await db
      .update(jobs)
      .set({ contentHash: 'hash-changed' })
      .where(eq(jobs.id, job.id));
    await expect(s.view(job.id)).resolves.toMatchObject({
      status: 'stale',
      because: ['profile', 'job'],
    });
  });

  it('says why a job can’t be assessed yet', async () => {
    const unread = await addJob('Unread', { extracted: false });
    const s = service();
    await expect(s.view(unread.id)).resolves.toEqual({
      status: 'unavailable',
      reason: 'not_extracted',
    });
    await expect(s.assess(unread.id)).rejects.toMatchObject({
      response: { code: 'job_not_extracted' },
    });
    await expect(s.assess(999_999)).rejects.toMatchObject({ status: 404 });

    const read = await addJob('Read');
    await db.delete(profileFacts);
    await expect(s.view(read.id)).resolves.toEqual({
      status: 'unavailable',
      reason: 'no_facts',
    });
    await expect(s.assess(read.id)).rejects.toMatchObject({
      response: { code: 'profile_no_facts' },
    });
    // And the automatic run skips everything without spending
    await expect(s.refresh()).resolves.toMatchObject({ assessed: 0 });
    expect(calls).toEqual([]);
  });

  it('pays once for a job clicked twice while it runs', async () => {
    const job = await addJob('Frontend');
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    answer = async () => {
      await held;
      return example;
    };
    const s = service();
    const first = s.assess(job.id);
    // Let the first call start before the second
    await new Promise((r) => setTimeout(r, 20));
    await expect(s.view(job.id)).resolves.toEqual({ status: 'running' });
    await expect(s.assess(job.id)).rejects.toMatchObject({
      response: { code: 'assessment_running' },
    });
    release();
    await first;
    expect(calls).toHaveLength(1);
  });

  it('shows the cost before spending, and stops at the budget', async () => {
    const job = await addJob('Frontend');
    answer = async (input) => ({
      ...example,
      assessment: input.dryRun ? null : example.assessment,
      estimated_cost_usd: 0.0011,
    });
    await expect(service().estimate(job.id)).resolves.toEqual({
      estimatedCostUsd: 0.0011,
      spentThisMonthUsd: 0,
      budgetUsd: 5,
    });
    expect(await db.select().from(llmCalls)).toEqual([]);

    await db
      .insert(llmCalls)
      .values({ task: 'extract_job', status: 'ok', costUsd: 5, latencyMs: 1 });
    await expect(service().assess(job.id)).rejects.toMatchObject({
      code: 'budget_exceeded',
    });
    await expect(service().refresh()).resolves.toMatchObject({
      assessed: 0,
      stoppedBy: 'budget_exceeded',
    });
  });

  it(`leaves a job alone after ${MAX_FIT_FAILURES} failed assessments on its content`, async () => {
    await addJob('Flaky');
    answer = async () => {
      throw new AiError('llm_invalid_response', 'twice wrong', {
        inputTokens: 10,
        outputTokens: 5,
        costUsd: 0.0001,
        attempts: 2,
      });
    };
    for (let i = 0; i < MAX_FIT_FAILURES; i++) {
      await expect(service().refresh()).resolves.toMatchObject({ failed: 1 });
    }
    await expect(service().refresh()).resolves.toMatchObject({
      assessed: 0,
      failed: 0,
    });
    expect(calls).toHaveLength(MAX_FIT_FAILURES);
  });

  it('keeps my feedback on an assessment: agree, or disagree with my own verdict', async () => {
    const job = await addJob('Frontend');
    const s = service();
    await s.assess(job.id);
    const [{ id }] = await db.select().from(fitAssessments);

    await expect(
      s.saveFeedback(id, { agree: true, myVerdict: null, comment: null }),
    ).resolves.toMatchObject({
      agree: true,
      myVerdict: null,
    });
    // Changing my mind replaces it: one row per assessment
    await s.saveFeedback(id, {
      agree: false,
      myVerdict: 'ready',
      comment: 'It undervalues the React work',
    });
    expect(await db.select().from(fitFeedback)).toHaveLength(1);
    await expect(s.view(job.id)).resolves.toMatchObject({
      status: 'ready',
      assessment: {
        feedback: {
          agree: false,
          myVerdict: 'ready',
          comment: 'It undervalues the React work',
        },
      },
    });
    // The feed card shows my verdict next to the AI's
    const [card] = await new FeedRepository(db).feed(
      {
        q: undefined,
        new: false,
        closed: 'hide',
        notInterested: 'show',
        setAside: 'show',
      },
      undefined,
      10,
    );
    expect(card.fit).toMatchObject({ verdict: 'stretch', myVerdict: 'ready' });

    // A re-run is a new assessment, with no feedback yet
    await s.assess(job.id);
    await expect(s.view(job.id)).resolves.toMatchObject({
      assessment: { feedback: null },
    });

    await s.deleteFeedback(id);
    expect(await db.select().from(fitFeedback)).toEqual([]);
  });

  it('refuses disagreeing with the verdict the AI gave, and an unknown assessment', async () => {
    const job = await addJob('Frontend');
    await service().assess(job.id);
    const [{ id }] = await db.select().from(fitAssessments);
    // The example's verdict is stretch: "Not yet" disagrees, "stretch" is no
    // choice, and a verdict of my own must differ
    await db.update(fitAssessments).set({ verdict: 'ready' });
    await expect(
      service().saveFeedback(id, {
        agree: false,
        myVerdict: 'ready',
        comment: null,
      }),
    ).rejects.toMatchObject({ response: { code: 'same_verdict' } });
    await expect(
      service().saveFeedback(999_999, {
        agree: true,
        myVerdict: null,
        comment: null,
      }),
    ).rejects.toMatchObject({ status: 404 });
    // The database holds the rule too: a verdict exactly when disagreeing
    await expect(
      db
        .insert(fitFeedback)
        .values({ assessmentId: id, agree: true, myVerdict: 'ready' }),
    ).rejects.toThrow();
  });
});
