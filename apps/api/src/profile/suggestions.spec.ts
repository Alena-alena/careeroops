import type { CvDraft } from '../ai/extraction.js';
import {
  factKey,
  newSuggestions,
  roleKey,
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
