import type { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { AiClient, FitInput } from '../ai/ai-client.js';
import { AiRepository } from '../ai/ai.repository.js';
import { AiService } from '../ai/ai.service.js';
import type { ExtractionService } from '../ai/extraction.service.js';
import extractExample from '../ai/extract-job.example.json' with { type: 'json' };
import type { LetterPart, WriteLetterResponse } from '../ai/extraction.js';
import { FitRepository } from '../ai/fit.repository.js';
import example from '../ai/write-letter.example.json' with { type: 'json' };
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import {
  companies,
  jobExtractions,
  jobs,
  llmCalls,
  profile,
  profileFacts,
  sources,
} from '../db/schema.js';
import { LetterService } from './letter.service.js';
import { LettersRepository } from './letters.repository.js';

const settings: Partial<Env> = { LLM_MONTHLY_BUDGET_USD: 5, NODE_ENV: 'test' };
const config = {
  get: (key: keyof Env) => settings[key],
} as unknown as ConfigService<Env, true>;

const written = example as WriteLetterResponse;
const BOTH: LetterPart[] = ['cover_letter', 'experience_summary'];

describe('Letters (database)', () => {
  let db: Db;
  let pool: Pool;
  let jobId: number;
  let calls: FitInput[];
  let asks: { parts: LetterPart[]; posting: string | null }[];
  let reads: number[];
  let answer: () => Promise<WriteLetterResponse>;

  const service = () => {
    const client = {
      configured: true,
      writeLetter: async (
        input: FitInput,
        ask: { parts: LetterPart[]; posting: string | null },
      ) => {
        calls.push(input);
        asks.push(ask);
        return input.dryRun ? { ...written, letter: null } : answer();
      },
    } as unknown as AiClient;
    const fit = new FitRepository(db);
    const ai = new AiService(client, new AiRepository(db), fit, config);
    const extraction = {
      readOne: async (id: number) => {
        reads.push(id);
      },
    } as unknown as ExtractionService;
    return new LetterService(ai, extraction, fit, new LettersRepository(db));
  };

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    calls = [];
    asks = [];
    reads = [];
    answer = async () => written;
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
    const [job] = await db
      .insert(jobs)
      .values({
        sourceId: source.id,
        companyId: company.id,
        externalId: 'fe',
        title: 'Senior Frontend Engineer',
        applyUrl: 'https://example.com/fe',
        contentHash: 'hash-fe',
        descriptionText: 'We build AI-powered products.',
      })
      .returning();
    jobId = job.id;
    await db.insert(jobExtractions).values({
      jobId,
      contentHash: 'hash-fe',
      model: 'gpt-6-luna',
      promptVersion: 'extract_job/v2',
      data: extractExample.data as never,
    });
    await db.insert(profile).values({ id: 1, version: 3, fitVersion: 3 });
    await db
      .insert(profileFacts)
      .overridingSystemValue()
      .values(
        (
          [
            [1, 'role', 'Frontend Team Lead, Revuze, March 2025 - Present'],
            [
              3,
              'achievement',
              'Cut the Playwright pipeline from 90 to 40 minutes',
            ],
            [4, 'project', 'Built a shared React component library'],
          ] as const
        ).map(([id, kind, text], position) => ({
          id,
          kind,
          text,
          skills: [],
          position,
        })),
      );
  });

  it('shows the cost first, with no model call stored', async () => {
    await expect(service().estimate(jobId, BOTH)).resolves.toMatchObject({
      estimatedCostUsd: 0.0012,
      budgetUsd: 5,
    });
    expect(calls[0]).toMatchObject({ dryRun: true });
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  it('stores each writing as the next version, with its call', async () => {
    const letters = service();
    const first = await letters.write(jobId, BOTH);
    expect(first).toMatchObject({
      jobId,
      version: 1,
      source: 'ai',
      profileVersion: 3,
      stale: false,
      promptVersion: 'write_letter/v3',
      content: {
        coverLetter: { factIds: [1, 3, 4] },
        experienceSummary: { factIds: [1, 3, 4] },
      },
    });
    expect(first.content.coverLetter!.text).toMatch(/^I am a Frontend/);
    await letters.write(jobId, BOTH);
    const logged = await db.select().from(llmCalls);
    expect(logged.map((c) => c.task)).toEqual(['write_letter', 'write_letter']);

    await db.update(profile).set({ version: 4, fitVersion: 4 });
    const list = await letters.list(jobId);
    expect(list.running).toBe(false);
    expect(list.versions.map((v) => [v.version, v.stale])).toEqual([
      [2, true],
      [1, true],
    ]);
  });

  it('writes only the text asked for, from the posting as published', async () => {
    answer = async () => ({
      ...written,
      letter: { ...written.letter!, experience_summary: null },
    });
    const one = await service().write(jobId, ['cover_letter']);
    expect(asks[0]).toEqual({
      parts: ['cover_letter'],
      posting: 'We build AI-powered products.',
    });
    expect(one.content).toEqual({
      coverLetter: expect.objectContaining({ factIds: [1, 3, 4] }),
    });
  });

  it('refuses an answer that leaves out a text asked for', async () => {
    answer = async () => ({
      ...written,
      letter: { ...written.letter!, cover_letter: null },
    });
    await expect(service().write(jobId, BOTH)).rejects.toMatchObject({
      code: 'ai_bad_response',
    });
    expect((await service().list(jobId)).versions).toEqual([]);
  });

  it('refuses a letter citing a fact the profile lacks, and logs its cost', async () => {
    const lie = structuredClone(written);
    lie.letter!.cover_letter!.fact_ids = [99];
    answer = async () => lie;
    await expect(service().write(jobId, BOTH)).rejects.toMatchObject({
      code: 'ai_bad_response',
    });
    expect((await service().list(jobId)).versions).toEqual([]);
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({
      task: 'write_letter',
      status: 'bad_response',
    });
  });

  it('does not pay twice for a second click while one is written', async () => {
    let finish!: () => void;
    answer = () =>
      new Promise((resolve) => {
        finish = () => resolve(written);
      });
    const letters = service();
    const running = letters.write(jobId, BOTH);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect((await letters.list(jobId)).running).toBe(true);
    await expect(letters.write(jobId, BOTH)).rejects.toMatchObject({
      response: { code: 'letter_running' },
    });
    finish();
    await running;
    expect(calls).toHaveLength(1);
  });

  it('saves my edit as the next version; refuses another job or a deleted fact', async () => {
    const letters = service();
    const ai = await letters.write(jobId, BOTH);
    const content = structuredClone(ai.content);
    content.experienceSummary!.text = 'Frontend lead who ships fast pipelines.';
    const edited = await letters.edit(jobId, ai.id, content);
    expect(edited).toMatchObject({
      version: 2,
      source: 'edit',
      basedOnId: ai.id,
      model: null,
      content: { experienceSummary: { text: content.experienceSummary!.text } },
    });
    await expect(letters.edit(jobId + 1, ai.id, content)).rejects.toMatchObject(
      { status: 404 },
    );
    await db.delete(profileFacts).where(sql`id = 4`);
    await expect(letters.edit(jobId, ai.id, content)).rejects.toMatchObject({
      response: { code: 'unknown_facts' },
    });
  });

  it('prices and reads a job the AI has not read, in the same click', async () => {
    await db.delete(jobExtractions);
    const estimate = await service().estimate(jobId, BOTH);
    expect(estimate.estimatedCostUsd).toBeCloseTo((0.0005 + 0.001) * 1.5);
    expect(calls).toEqual([]);
    await expect(service().write(jobId, BOTH)).rejects.toMatchObject({
      response: { code: 'job_not_extracted' },
    });
    expect(reads).toEqual([jobId]);
  });

  it('says why a job cannot have a letter yet', async () => {
    await expect(service().write(jobId + 1, BOTH)).rejects.toMatchObject({
      status: 404,
    });
    await db.delete(profileFacts);
    await expect(service().estimate(jobId, BOTH)).rejects.toMatchObject({
      response: { code: 'profile_no_facts' },
    });
    expect(calls).toEqual([]);
  });
});
