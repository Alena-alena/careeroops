import { postingSkillFinder } from './posting-skills.js';

describe('postingSkillFinder', () => {
  const find = postingSkillFinder([]);

  it('finds dictionary skills by any spelling, in the order the posting names them', () => {
    expect(find('We use Postgres, React.js and TypeScript.')).toEqual([
      'PostgreSQL',
      'React',
      'TypeScript',
    ]);
  });

  it('counts a skill once however often it appears', () => {
    expect(find('React, react, ReactJS')).toEqual(['React']);
  });

  it('keeps symbols that make a skill: C++ and C#, not C', () => {
    expect(find('Experience with C++ or C#')).toEqual(['C++', 'C#']);
  });

  it('prefers the longer name: React Native is not React', () => {
    expect(find('Build apps in React Native')).toEqual(['React Native']);
  });

  it('ends a name before a full stop, not inside Node.js', () => {
    expect(find('We love Node.js. Also Vue.')).toEqual(['Node.js', 'Vue']);
  });

  it('does not find skills inside other words', () => {
    expect(find('Google Analytics, JavaScript')).toEqual(['JavaScript']);
  });

  it('reads words that are also skills only as written', () => {
    expect(find('Ready to go? Get some rest.')).toEqual([]);
    expect(find('Backend in Go with a REST API')).toEqual(['Go', 'REST']);
  });

  it('skips spellings that are ordinary words in running text', () => {
    expect(find('Next steps: performance reviews and testing.')).toEqual([]);
    // The skill still counts by its other names
    expect(find('Next.js and NestJS')).toEqual(['Next.js', 'NestJS']);
  });

  it('also looks for my own skills the dictionary does not know', () => {
    const mine = postingSkillFinder(['Figma', 'Data viz']);
    expect(mine('Figma prototypes and data viz')).toEqual([
      'Figma',
      'Data viz',
    ]);
  });
});
