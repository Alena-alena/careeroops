import type { Reading } from './baseline.js';
import { labelledCountries, score, type LabelledJob } from './metrics.js';

const job = (label: Partial<LabelledJob['label']> = {}): LabelledJob => ({
  id: 1,
  company: 'Acme',
  title: 'Senior Frontend Engineer',
  location: 'Remote · Poland',
  text: '',
  label: {
    role: 'frontend',
    level: 'senior',
    workMode: 'remote',
    where: ['Poland'],
    mustHave: ['React', 'TypeScript'],
    ...label,
  },
});

const reading = (over: Partial<Reading> = {}): Reading => ({
  role: 'frontend',
  level: 'senior',
  workMode: 'remote',
  where: ['Poland'],
  mustHave: ['React', 'TypeScript'],
  ...over,
});

describe('score', () => {
  it('counts a posting read as labelled as right on every field', () => {
    const { fields } = score([job()], () => reading());
    expect(fields).toEqual({
      role: 1,
      level: 1,
      workMode: 1,
      whereExact: 1,
      whereOverlap: 1,
      skills: { precision: 1, recall: 1, f1: 1 },
    });
  });

  it('takes skill spellings the dictionary joins as the same skill', () => {
    const { fields } = score([job({ mustHave: ['Postgres'] })], () =>
      reading({ mustHave: ['PostgreSQL', 'Docker'] }),
    );
    expect(fields.skills).toEqual({
      precision: 0.5,
      recall: 1,
      f1: 2 / 3,
    });
  });

  it('gives partial credit for overlapping countries', () => {
    const { fields, jobs } = score([job({ where: ['DACH'] })], () =>
      reading({ where: ['Germany'] }),
    );
    expect(fields.whereExact).toBe(0);
    expect(jobs[0].where.overlap).toBeCloseTo(1 / 3);
  });

  it('lists what was missed and what was extra', () => {
    const { jobs } = score([job()], () =>
      reading({ role: 'fullstack', mustHave: ['React', 'Go'] }),
    );
    expect(jobs[0]).toMatchObject({
      role: ['frontend', 'fullstack'],
      skills: { missed: ['TypeScript'], extra: ['Go'] },
    });
  });

  it('counts an alternative group as found when any of them is', () => {
    const { fields, jobs } = score(
      [job({ mustHave: ['React | Vue', 'AWS | Azure'] })],
      () => reading({ mustHave: ['Vue', 'Go'] }),
    );
    expect(fields.skills).toMatchObject({ precision: 0.5, recall: 0.5 });
    expect(jobs[0].skills).toEqual({ missed: ['AWS | Azure'], extra: ['Go'] });
  });

  it('takes both alternatives found as right, not as an extra', () => {
    const { fields } = score([job({ mustHave: ['React | Vue'] })], () =>
      reading({ mustHave: ['React', 'Vue'] }),
    );
    expect(fields.skills).toMatchObject({ precision: 1, recall: 1 });
  });

  it('wants the same set of levels for a range in the title', () => {
    const range = job({ level: 'mid|senior' });
    expect(
      score([range], () => reading({ level: 'senior' })).fields.level,
    ).toBe(0);
    const spaced = job({ level: 'mid | senior' });
    expect(
      score([spaced], () => reading({ level: 'mid|senior' as never })).fields
        .level,
    ).toBe(1);
    expect(
      score([job({ level: 'senior' })], () => reading()).fields.level,
    ).toBe(1);
  });
});

describe('labelledCountries', () => {
  it('reads "Not stated" as no countries', () => {
    expect(labelledCountries(['Not stated'])).toEqual([]);
  });
});
