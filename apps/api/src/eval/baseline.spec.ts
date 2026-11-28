import { baselineReader, countriesIn, levelOf, roleOf } from './baseline.js';

describe('roleOf', () => {
  it.each([
    ['Senior Full-stack Engineer', 'fullstack'],
    ['Frontend Developer (React Js / Next Js)', 'frontend'],
    ['React Native Developer (Middle/Senior)', 'mobile'],
    ['Senior .Net Developer', 'backend'],
    ['Senior Mobile Developer', 'mobile'],
    ['Golang Engineer – Senior', 'backend'],
    ['Solutions Architect (Java/Node/.NET)', 'architect'],
    ['AI Engineer', 'ai'],
    ['Senior Staff Data Scientist', 'data'],
    ['Engineering Manager - Pipelines', 'management'],
    ['Senior Talent Acquisition Manager', 'non_tech'],
  ])('reads %s as %s', (title, role) => {
    expect(roleOf(title)).toBe(role);
  });
});

describe('levelOf', () => {
  it.each([
    ['Senior .Net Developer', 'senior'],
    ['Principal Engineer', 'principal'],
    ['Senior Staff Engineer', 'staff'],
    ['Senior Frontend Developer / Tech Lead', 'lead'],
    ['React Native Developer (Middle/Senior)', 'senior'],
    ['Full Stack Engineer', 'unstated'],
  ])('reads %s as %s', (title, level) => {
    expect(levelOf(title)).toBe(level);
  });
});

describe('baselineReader', () => {
  it('reads every field of a posting', () => {
    const read = baselineReader();
    expect(
      read({
        title: 'Senior Frontend Engineer',
        location: 'Remote · Poland',
        text: 'You know React and TypeScript.',
      }),
    ).toEqual({
      role: 'frontend',
      level: 'senior',
      workMode: 'remote',
      where: ['Poland'],
      mustHave: ['React', 'TypeScript'],
    });
  });

  it('expands regions into countries', () => {
    expect(countriesIn('Remote · DACH')).toEqual([
      'Austria',
      'Germany',
      'Switzerland',
    ]);
  });
});
