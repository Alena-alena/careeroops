import type { ConfigService } from '@nestjs/config';
import { FitRepository } from '../ai/fit.repository.js';
import { InMemoryDisk } from '@nestjs/storage';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import { type AiClient, AiError } from '../ai/ai-client.js';
import { AiRepository } from '../ai/ai.repository.js';
import { AiService } from '../ai/ai.service.js';
import type { ExtractionService } from '../ai/extraction.service.js';
import example from '../ai/parse-cv.example.json' with { type: 'json' };
import type { CvDraft, ParseCvResponse } from '../ai/extraction.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import { cvFiles, cvSuggestions, llmCalls } from '../db/schema.js';
import type { MatchingService } from '../matching/matching.service.js';
import { CvsRepository } from './cvs.repository.js';
import { ProfileRepository, type ProfileInput } from './profile.repository.js';
import { SuggestionsRepository } from './suggestions.repository.js';
import { SuggestionsService } from './suggestions.service.js';

const base: ProfileInput = {
  currency: 'EUR',
  workModes: ['remote'],
  countries: ['Poland'],
  language: 'English',
  facts: [
    {
      kind: 'role',
      text: 'Senior Frontend Engineer, Acme, 2021-2024',
      skills: ['React'],
    },
  ],
  skills: [{ name: 'React', level: 'strong' }],
  roles: [],
};

const DRAFT: CvDraft = {
  facts: [
    // Already in the profile, said another way: left out
    {
      kind: 'role',
      text: 'Senior frontend engineer — Acme (2021–2024)',
      skills: [],
    },
    {
      kind: 'achievement',
      text: 'Cut page load time by 40% with code splitting',
      skills: ['React', 'Webpack'],
    },
    { kind: 'language', text: 'English', skills: [] },
  ],
  skills: [
    { name: 'React.js', level: 'strong', evidence: 'Acme' },
    { name: 'Angular', level: 'some', evidence: 'Beta' },
  ],
  roles: [{ title: 'Frontend Engineer', level: 'Senior', reason: 'Six years' }],
};

describe('SuggestionsService (database)', () => {
  let db: Db;
  let pool: Pool;
  let disk: InMemoryDisk;
  let profiles: ProfileRepository;
  let cvId: number;
  // What the AI service answers, and every call it got
  let answer: (dryRun: boolean) => Promise<ParseCvResponse>;
  let sent: Parameters<AiClient['parseCv']>[0][];
  const fitRefresh = vi.fn(async () => undefined);
  const extractionRefresh = vi.fn(async () => null);

  const service = () => {
    const client = {
      configured: true,
      parseCv: async (input: Parameters<AiClient['parseCv']>[0]) => {
        sent.push(input);
        return answer(input.dryRun);
      },
    } as unknown as AiClient;
    const config = {
      get: (key: keyof Env) =>
        ({ LLM_MONTHLY_BUDGET_USD: 5, NODE_ENV: 'test' })[key as string],
    } as unknown as ConfigService<Env, true>;
    return new SuggestionsService(
      new AiService(
        client,
        new AiRepository(db),
        new FitRepository(db),
        config,
      ),
      new CvsRepository(db),
      disk,
      profiles,
      new SuggestionsRepository(db),
      { refresh: fitRefresh } as unknown as MatchingService,
      { refresh: extractionRefresh } as unknown as ExtractionService,
    );
  };

  const response = (draft: CvDraft | null, cost = 0.0004): ParseCvResponse =>
    ({
      ...example,
      draft,
      model: 'gpt-test',
      cost_usd: cost,
    }) as ParseCvResponse;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    profiles = new ProfileRepository(db);
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetTestDb(db);
    disk = new InMemoryDisk();
    await disk.put('cvs/one.pdf', Buffer.from('%PDF-1.4 my cv'));
    [{ id: cvId }] = await db
      .insert(cvFiles)
      .values({
        filename: 'cv.pdf',
        storageKey: 'cvs/one.pdf',
        size: 14,
        sha256: 'a',
      })
      .returning({ id: cvFiles.id });
    await profiles.save(base, 0);
    sent = [];
    answer = async (dryRun) => response(dryRun ? null : DRAFT);
    fitRefresh.mockClear();
    extractionRefresh.mockClear();
  });

  it('estimates the cost first, with no model call logged', async () => {
    const estimate = await service().estimate(cvId);
    expect(estimate).toEqual({
      estimatedCostUsd: example.estimated_cost_usd,
      pages: 1,
      spentThisMonthUsd: 0,
      budgetUsd: 5,
    });
    expect(sent[0]).toMatchObject({ dryRun: true });
    expect(await db.select().from(llmCalls)).toHaveLength(0);
  });

  it('sends the file and what the profile has, and adds only the new items as pending', async () => {
    const result = await service().analyse(cvId);

    expect(sent[0].pdf.toString()).toBe('%PDF-1.4 my cv');
    expect(sent[0].existingFacts).toEqual([
      expect.objectContaining({ kind: 'role', text: base.facts[0].text }),
    ]);
    expect(sent[0].existingSkills).toEqual(['React']);

    expect(result.added.map((s) => [s.kind, s.status, s.cv?.filename])).toEqual(
      [
        ['fact', 'pending', 'cv.pdf'],
        ['fact', 'pending', 'cv.pdf'],
        ['skill', 'pending', 'cv.pdf'],
        ['role', 'pending', 'cv.pdf'],
      ],
    );
    // The Acme role and React are in the profile already
    expect(result.inProfile).toBe(2);
    expect(result).toMatchObject({ costUsd: 0.0004, budgetUsd: 5 });

    // The call is logged with its cost, and the suggestions point at it
    const [call] = await db.select().from(llmCalls);
    expect(call).toMatchObject({
      task: 'parse_cv',
      status: 'ok',
      costUsd: 0.0004,
    });
    const rows = await db.select().from(cvSuggestions);
    expect(rows.every((r) => r.llmCallId === call.id)).toBe(true);

    // The profile itself is untouched
    expect((await profiles.get()).facts).toHaveLength(1);
  });

  // A second CV file, as when I upload a newer version of my CV
  const secondCv = async () => {
    await disk.put('cvs/two.pdf', Buffer.from('%PDF-1.4 my newer cv'));
    const [{ id }] = await db
      .insert(cvFiles)
      .values({
        filename: 'cv2.pdf',
        storageKey: 'cvs/two.pdf',
        size: 20,
        sha256: 'b',
      })
      .returning({ id: cvFiles.id });
    return id;
  };

  it('never suggests an item twice, nor one I rejected', async () => {
    const s = service();
    const first = await s.analyse(cvId);
    const angular = first.added.find((x) => x.kind === 'skill')!;
    await s.reject(angular.id);

    // Another CV saying the same: nothing new
    const again = await s.analyse(await secondCv());
    expect(again.added).toEqual([]);
    expect(again.suggestedBefore).toBe(4);
    expect((await s.list()).map((x) => x.id)).not.toContain(angular.id);
  });

  it('never suggests a fact again in other words', async () => {
    const s = service();
    await s.analyse(cvId);
    // The next read words the achievement anew
    answer = async (dryRun) =>
      response(
        dryRun
          ? null
          : {
              ...DRAFT,
              facts: [
                {
                  kind: 'achievement',
                  text: 'Cut the page load time by 40% using code splitting',
                  skills: ['React'],
                },
              ],
            },
      );
    const again = await s.analyse(await secondCv());
    expect(again.added.filter((x) => x.kind === 'fact')).toEqual([]);
  });

  it('a new read of the same CV replaces what it left pending', async () => {
    const s = service();
    const first = await s.analyse(cvId);
    const again = await s.analyse(cvId);
    const pending = await s.list();
    // The same items once, from the newer read
    expect(pending).toHaveLength(first.added.length);
    expect(pending.map((x) => x.id)).toEqual(
      expect.arrayContaining(again.added.map((x) => x.id)),
    );
    expect(pending.some((x) => first.added.some((f) => f.id === x.id))).toBe(
      false,
    );
  });

  it('deleting a CV takes what it left pending, and keeps what I decided', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    await s.reject(added[0].id);
    await new CvsRepository(db).delete(cvId);
    expect(await s.list()).toEqual([]);
    const rows = await db.select().from(cvSuggestions);
    expect(rows.map((r) => [r.status, r.cvId])).toEqual([['rejected', null]]);
  });

  it('deletes a suggestion without a verdict: a later read may suggest it again', async () => {
    const s = service();
    const first = await s.analyse(cvId);
    const skill = first.added.find((x) => x.kind === 'skill')!;
    await s.remove(skill.id);
    expect((await s.list()).map((x) => x.id)).not.toContain(skill.id);

    // Unlike a rejected one, it comes back with the next read of another CV
    const again = await s.analyse(await secondCv());
    expect(again.added.map((x) => x.kind)).toEqual(['skill']);

    // Decided ones stay: they keep an item from being suggested twice
    const fact = first.added.find((x) => x.kind === 'fact')!;
    await s.reject(fact.id);
    await expect(s.remove(fact.id)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'suggestion_decided' }),
    });
    await expect(s.remove(999_999)).rejects.toMatchObject({ status: 404 });
  });

  it('deletes every pending suggestion of a kind and leaves the rest', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    const facts = added.filter((x) => x.kind === 'fact');
    await s.reject(facts[0].id);

    await expect(s.removeAll('fact')).resolves.toEqual({
      removed: facts.length - 1,
    });
    const left = await s.list();
    expect(left.some((x) => x.kind === 'fact')).toBe(false);
    expect(left.length).toBe(added.length - facts.length);
    // The rejected fact still blocks it from coming back
    const again = await s.analyse(await secondCv());
    expect(again.added.map((x) => x.kind)).toEqual(
      Array(facts.length - 1).fill('fact'),
    );
  });

  it('accepting writes that one item into the profile and recounts the fit', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    const achievement = added.find(
      (x) =>
        x.kind === 'fact' &&
        (x.data as { kind: string }).kind === 'achievement',
    )!;

    const { profile, suggestion } = await s.accept(achievement.id);

    expect(suggestion.status).toBe('accepted');
    expect(profile.facts.map((f) => f.text)).toEqual([
      base.facts[0].text,
      'Cut page load time by 40% with code splitting',
    ]);
    // The fact's skills by their dictionary names
    expect(profile.facts[1].skills).toEqual(['React', 'Webpack']);
    expect(profile.version).toBe(2);
    expect(fitRefresh).toHaveBeenCalled();
    expect(extractionRefresh).toHaveBeenCalled();
    // The confirmed fact kept its id and text
    expect(profile.facts[0]).toMatchObject({ text: base.facts[0].text });
  });

  it('accepts a skill and a role, edited if I edit them', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    const skill = added.find((x) => x.kind === 'skill')!;
    const role = added.find((x) => x.kind === 'role')!;

    await s.accept(skill.id, {
      name: 'Angular',
      level: 'learning',
      evidence: 'Beta',
    });
    const { profile } = await s.accept(role.id);

    expect(profile.skills).toContainEqual({
      name: 'Angular',
      level: 'learning',
    });
    expect(profile.roles).toEqual([
      expect.objectContaining({ title: 'Frontend Engineer', level: 'Senior' }),
    ]);
  });

  it('asks to edit a fact shorter than the profile takes', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    const english = added.find(
      (x) =>
        x.kind === 'fact' && (x.data as { text: string }).text === 'English',
    )!;
    await expect(s.accept(english.id)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'validation_failed' }),
    });
    // Still pending, and accepted once edited
    const { profile } = await s.accept(english.id, {
      kind: 'language',
      text: 'English, C1 level',
      skills: [],
    });
    expect(profile.facts.map((f) => f.text)).toContain('English, C1 level');
  });

  it('decides each suggestion once', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    await s.reject(added[0].id);
    await expect(s.accept(added[0].id)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'suggestion_decided' }),
    });
    await expect(s.reject(added[0].id)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'suggestion_decided' }),
    });
  });

  it('leaves a skill I added by hand meanwhile as I set it', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    const current = await profiles.get();
    await profiles.save(
      {
        ...base,
        facts: current.facts,
        skills: [...current.skills, { name: 'Angular', level: 'strong' }],
      },
      current.version,
    );
    const { profile, suggestion } = await s.accept(
      added.find((x) => x.kind === 'skill')!.id,
    );
    expect(suggestion.status).toBe('accepted');
    expect(profile.skills).toContainEqual({ name: 'Angular', level: 'strong' });
  });

  it('turns an unreadable CV into a 422 with the reason, and spends nothing', async () => {
    answer = async () => {
      throw new AiError('cv_unreadable', 'A scan', undefined, 'CV_NO_TEXT');
    };
    await expect(service().analyse(cvId)).rejects.toMatchObject({
      status: 422,
      response: expect.objectContaining({
        code: 'cv_unreadable',
        reason: 'CV_NO_TEXT',
      }),
    });
    expect(await db.select().from(llmCalls)).toHaveLength(0);
  });

  it('refuses over the budget without calling, as 402', async () => {
    await db
      .insert(llmCalls)
      .values({ task: 'extract_job', status: 'ok', costUsd: 5, latencyMs: 1 });
    await expect(service().analyse(cvId)).rejects.toMatchObject({
      status: 402,
      response: expect.objectContaining({ code: 'budget_exceeded' }),
    });
    expect(sent).toEqual([]);
  });

  it('refuses to grow the profile past what its page can save', async () => {
    const s = service();
    const { added } = await s.analyse(cvId);
    const role = added.find((x) => x.kind === 'role')!;
    const current = await profiles.get();
    await profiles.save(
      {
        ...base,
        facts: current.facts,
        roles: Array.from({ length: 20 }, (_, i) => ({
          title: `Role ${i}`,
          level: 'Senior',
          minSalary: null,
          targetSalary: null,
          note: null,
        })),
      },
      current.version,
    );
    await expect(s.accept(role.id)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'profile_full' }),
    });
    // Still pending, for when there is room
    expect((await s.list()).map((x) => x.id)).toContain(role.id);
  });

  it('says so when the CV file is gone from storage', async () => {
    await disk.delete('cvs/one.pdf');
    await expect(service().estimate(cvId)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'cv_file_missing' }),
    });
  });

  it('is a 404 for a CV that is not there', async () => {
    await expect(service().estimate(999)).rejects.toMatchObject({
      status: 404,
    });
  });
});
