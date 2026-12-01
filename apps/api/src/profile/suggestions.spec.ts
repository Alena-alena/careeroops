import type { CvDraft } from '../ai/extraction.js';
import {
  factKey,
  newSuggestions,
  roleKey,
  sameFact,
  skillItemKey,
} from './suggestions.js';

const empty = { facts: [], skills: [], roles: [] };

const draft = (over: Partial<CvDraft> = {}): CvDraft => ({
  facts: [],
  skills: [],
  roles: [],
  ...over,
});

describe('item keys', () => {
  it('reads a fact the same whatever its punctuation and case', () => {
    expect(factKey('role', 'Senior Frontend Engineer, Acme (2021–2024).')).toBe(
      factKey('role', 'senior frontend engineer acme 2021 2024'),
    );
    // Another kind is another item
    expect(factKey('project', 'Acme')).not.toBe(factKey('role', 'Acme'));
  });

  it('reads a skill by the dictionary, a role by its words', () => {
    expect(skillItemKey('React.js')).toBe(skillItemKey('React'));
    expect(skillItemKey('Postgres')).toBe(skillItemKey('PostgreSQL'));
    expect(roleKey('Frontend  Engineer')).toBe(roleKey('frontend engineer'));
  });
});

describe('newSuggestions', () => {
  it('leaves out what the profile already has, said another way', () => {
    const { items, inProfile } = newSuggestions(
      draft({
        facts: [
          {
            kind: 'role',
            text: 'Senior Frontend Engineer, Acme, 2021-2024',
            skills: [],
          },
          { kind: 'achievement', text: 'Cut load time by 40%', skills: [] },
        ],
        skills: [
          { name: 'Postgres', level: 'strong', evidence: 'Acme' },
          { name: 'Go', level: 'some', evidence: 'Beta' },
        ],
        roles: [
          { title: 'Frontend engineer', level: 'Senior', reason: 'x' },
          { title: 'Full-Stack Engineer', level: 'Mid', reason: 'y' },
        ],
      }),
      {
        facts: [
          {
            id: 1,
            kind: 'role',
            about: '',
            text: 'Senior frontend engineer — Acme, 2021–2024',
            skills: [],
          },
        ],
        skills: [{ name: 'PostgreSQL', level: 'some' }],
        roles: [
          {
            id: 1,
            title: 'Frontend Engineer',
            level: 'Senior',
            minSalary: null,
            targetSalary: null,
            note: null,
          },
        ],
      },
    );
    expect(items.map((i) => [i.kind, i.data])).toEqual([
      [
        'fact',
        { kind: 'achievement', text: 'Cut load time by 40%', skills: [] },
      ],
      ['skill', { name: 'Go', level: 'some', evidence: 'Beta' }],
      ['role', { title: 'Full-Stack Engineer', level: 'Mid', reason: 'y' }],
    ]);
    expect(inProfile).toBe(3);
  });

  it('adds an item the draft repeats once, with the dictionary name', () => {
    const { items } = newSuggestions(
      draft({
        skills: [
          { name: 'react.js', level: 'strong', evidence: 'Acme' },
          { name: 'React', level: 'some', evidence: 'Beta' },
        ],
      }),
      empty,
    );
    expect(items).toHaveLength(1);
    expect(items[0].data).toMatchObject({ name: 'React', level: 'strong' });
  });

  it('skips an item with nothing but punctuation', () => {
    const { items } = newSuggestions(
      draft({ facts: [{ kind: 'project', text: '—', skills: [] }] }),
      empty,
    );
    expect(items).toEqual([]);
  });
});

describe('sameFact', () => {
  it.each([
    [
      'Integrated Vee, an LLM assistant (LibreChat fork), into five Angular applications, embedding the React app',
      'Integrated Vee, a LibreChat-fork LLM assistant, into five Angular applications by embedding the React app',
    ],
    [
      'Built the Prompt Library across Angular and React (catalog, search, saved prompts)',
      'Built the Prompt Library across Angular and React, with a catalog, search, and saved prompts',
    ],
    [
      'Cut the Playwright visual-regression pipeline from 90 to 40 minutes',
      'Cut the Playwright visual-regression pipeline (130+ screenshot tests across four apps) from 90 to 40 minutes',
    ],
  ])('reads two wordings of one fact as one: %s', (a, b) => {
    expect(sameFact(a, b)).toBe(true);
  });

  it.each([
    [
      'Frontend Team Lead, Revuze Project via AllstarsIT, March 2025–Present',
      'Senior Frontend Developer, Revuze Project via AllstarsIT, June 2022–March 2025',
    ],
    [
      'Frontend Developer, GettyImages Project via Luxoft, March 2018–December 2021',
      'Frontend Developer, Exponexy, September 2016–March 2018',
    ],
    ['—', 'Something real here'],
  ])('keeps different facts apart: %s', (a, b) => {
    expect(sameFact(a, b)).toBe(false);
  });
});

describe('newSuggestions and reworded facts', () => {
  const fact = (text: string) => ({
    kind: 'project' as const,
    text,
    skills: [],
  });

  it('leaves out a fact the profile or an earlier read has in other words, and a repeat in one draft', () => {
    const { items, inProfile, suggestedBefore } = newSuggestions(
      draft({
        facts: [
          fact(
            'Built the Prompt Library across Angular and React, with a catalog, search, and saved prompts',
          ),
          fact(
            'Cut the Playwright visual-regression pipeline from 90 to 40 minutes',
          ),
          fact(
            'Created a shared component library with Storybook for six apps',
          ),
          fact(
            'Created a shared component library with Storybook across six apps',
          ),
          fact(
            'Designed a config-driven block architecture with 19 block types',
          ),
        ],
      }),
      {
        ...empty,
        facts: [
          {
            id: 1,
            kind: 'project',
            about: '',
            text: 'Built the Prompt Library across Angular and React (catalog, search, saved prompts)',
            skills: [],
          },
        ],
      },
      [
        'Cut the Playwright visual-regression pipeline (130+ screenshot tests) from 90 to 40 minutes',
      ],
    );
    expect(items.map((i) => (i.data as { text: string }).text)).toEqual([
      'Created a shared component library with Storybook for six apps',
      'Designed a config-driven block architecture with 19 block types',
    ]);
    expect(inProfile).toBe(1);
    expect(suggestedBefore).toBe(1);
  });
});
