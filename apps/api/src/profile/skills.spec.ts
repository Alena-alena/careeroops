import { normalizeSkill, skillKey } from './skills.js';

describe('normalizeSkill', () => {
  it.each([
    ['React.js', 'React'],
    ['reactjs', 'React'],
    ['react js', 'React'],
    ['Postgres', 'PostgreSQL'],
    ['node', 'Node.js'],
    ['K8s', 'Kubernetes'],
    ['LLM app integration', 'LLM apps'],
    ['c#', 'C#'],
  ])('%s → %s', (typed, name) => {
    expect(normalizeSkill(typed)).toBe(name);
  });

  it('keeps a skill the dictionary lacks as typed, tidied', () => {
    expect(normalizeSkill('  Qwik   City ')).toBe('Qwik City');
  });

  it('keeps C# and C++ apart from C', () => {
    expect(skillKey('C#')).not.toBe(skillKey('C++'));
  });
});
