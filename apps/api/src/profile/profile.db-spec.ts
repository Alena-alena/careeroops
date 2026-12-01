import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import {
  ProfileRepository,
  StaleProfileError,
  UnknownFactError,
  type ProfileInput,
} from './profile.repository.js';

const input = (overrides: Partial<ProfileInput> = {}): ProfileInput => ({
  currency: 'EUR',
  workModes: ['remote'],
  countries: ['Poland'],
  language: 'English',
  facts: [
    {
      kind: 'achievement',
      text: 'Cut the Playwright pipeline from 90 to 40 minutes.',
      skills: ['Playwright'],
    },
  ],
  skills: [
    { name: 'TypeScript', level: 'strong' },
    { name: 'Python', level: 'learning' },
  ],
  roles: [
    {
      title: 'AI Engineer',
      level: 'Senior',
      minSalary: 60_000,
      targetSalary: 75_000,
      note: null,
    },
  ],
  ...overrides,
});

describe('ProfileRepository (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: ProfileRepository;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new ProfileRepository(db);
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  it('marks what the model read outdated only when that part changes', async () => {
    const fitVersion = async () =>
      (
        await db.execute<{ v: number }>(
          sql`select fit_version as v from profile where id = 1`,
        )
      ).rows[0].v;
    const first = await repo.save(input(), 0);
    expect(await fitVersion()).toBe(1);

    // A salary, the language, a country: not told to the model
    const second = await repo.save(
      input({
        language: 'Polish',
        countries: ['Poland', 'Germany'],
        roles: [{ ...input().roles[0], minSalary: 70_000 }],
        facts: first.facts,
      }),
      first.version,
    );
    expect(second.version).toBe(2);
    expect(await fitVersion()).toBe(1);

    // A fact reworded: what the model read is different now
    await repo.save(
      input({ facts: [{ ...second.facts[0], text: 'Cut it to 35 minutes.' }] }),
      second.version,
    );
    expect(await fitVersion()).toBe(2);
  });

  it('is empty at version 0 before the first save', async () => {
    expect(await repo.get()).toMatchObject({
      version: 0,
      updatedAt: null,
      facts: [],
      skills: [],
      roles: [],
    });
  });

  it('saves the whole profile and raises its version by one', async () => {
    const saved = await repo.save(input(), 0);
    expect(saved).toMatchObject({
      version: 1,
      countries: ['Poland'],
      facts: [{ kind: 'achievement', skills: ['Playwright'] }],
      // Strong first, then some, then learning
      skills: [
        { name: 'TypeScript', level: 'strong' },
        { name: 'Python', level: 'learning' },
      ],
      roles: [{ title: 'AI Engineer', minSalary: 60_000 }],
    });
    expect((await repo.save(input(), 1)).version).toBe(2);
  });

  it('keeps a role’s project, and none on other kinds', async () => {
    const saved = await repo.save(
      input({
        facts: [
          {
            kind: 'role',
            text: 'Frontend Team Lead, Revuze, March 2025–Present',
            about: 'Revuze is an AI-powered consumer intelligence platform.',
            skills: [],
          },
          {
            kind: 'project',
            text: 'Built the Prompt Library across Angular and React.',
            about: 'Not a role: no project to describe.',
            skills: [],
          },
        ],
      }),
      0,
    );
    expect(saved.facts.map((f) => f.about)).toEqual([
      'Revuze is an AI-powered consumer intelligence platform.',
      '',
    ]);
    // What the model reads changed: assessments and resumes are outdated
    const again = await repo.save(
      input({ facts: [{ ...saved.facts[0], about: 'Revuze, rewritten.' }] }),
      1,
    );
    const [{ fit_version }] = (
      await db.execute<{ fit_version: number }>(
        sql`select fit_version from profile`,
      )
    ).rows;
    expect(again.facts[0].about).toBe('Revuze, rewritten.');
    expect(fit_version).toBe(2);
  });

  it('keeps a fact’s id when it is edited, and deletes the facts left out', async () => {
    const first = await repo.save(
      input({
        facts: [
          {
            kind: 'role',
            text: 'Senior Frontend Engineer at Revuze.',
            skills: [],
          },
          {
            kind: 'project',
            text: 'Embedded an AI assistant in six apps.',
            skills: [],
          },
        ],
      }),
      0,
    );
    const [kept, dropped] = first.facts;

    const second = await repo.save(
      input({
        facts: [
          {
            id: kept.id,
            kind: 'role',
            text: 'Frontend team lead at Revuze.',
            skills: [],
          },
          {
            kind: 'education',
            text: 'MSc in Computer Science, 2014.',
            skills: [],
          },
        ],
      }),
      1,
    );

    expect(second.facts.map((f) => f.id)).toContain(kept.id);
    expect(second.facts.map((f) => f.id)).not.toContain(dropped.id);
    expect(second.facts[0]).toMatchObject({
      id: kept.id,
      text: 'Frontend team lead at Revuze.',
    });
  });

  it('refuses a save made from an older version, and writes nothing', async () => {
    await repo.save(input(), 0);
    // Another tab saved version 2 meanwhile
    await repo.save(input({ countries: ['Germany'] }), 1);

    await expect(
      repo.save(input({ countries: ['Spain'] }), 1),
    ).rejects.toBeInstanceOf(StaleProfileError);
    expect(await repo.get()).toMatchObject({
      version: 2,
      countries: ['Germany'],
    });
  });

  it('refuses a fact id the profile does not have', async () => {
    await expect(
      repo.save(
        input({
          facts: [
            {
              id: 999,
              kind: 'role',
              text: 'A fact from nowhere here.',
              skills: [],
            },
          ],
        }),
        0,
      ),
    ).rejects.toBeInstanceOf(UnknownFactError);
  });

  it('leaves the saved profile as it was when the save fails halfway', async () => {
    await repo.save(input(), 0);
    // The last step, the roles, fails after facts and skills were written
    // in the same transaction: a title of null breaks NOT NULL
    const broken = input({
      countries: ['Spain'],
      facts: [
        { kind: 'project', text: 'This fact must not survive.', skills: [] },
      ],
      skills: [{ name: 'Rust', level: 'some' }],
      roles: [
        {
          title: null as unknown as string,
          level: 'Senior',
          minSalary: null,
          targetSalary: null,
          note: null,
        },
      ],
    });

    await expect(repo.save(broken, 1)).rejects.toThrow();

    // Nothing of it: the version, the countries, the facts, the skills
    const now = await repo.get();
    expect(now).toMatchObject({ version: 1, countries: ['Poland'] });
    expect(now.facts.map((f) => f.text)).toEqual([
      'Cut the Playwright pipeline from 90 to 40 minutes.',
    ]);
    expect(now.skills.map((s) => s.name)).toEqual(['TypeScript', 'Python']);
    const [{ n }] = (
      await db.execute(sql`select count(*)::int as n from profile_facts`)
    ).rows as { n: number }[];
    expect(n).toBe(1);
  });
});
