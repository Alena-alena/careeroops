import { matchRole } from './roles.js';

describe('matchRole', () => {
  const roles = ['Frontend Engineer', 'Forward Deployed Engineer'];

  it.each([
    ['the same title', 'Frontend Engineer'],
    ['with a level', 'Senior Frontend Engineer'],
    ['with the qualifier as its own part', 'Software Engineer, Front-end'],
    [
      'with the qualifier after a dash',
      'Software Engineer - Frontend (Remote)',
    ],
    ['developer for engineer', 'Front End Developer'],
    ['a framework for frontend', 'Senior Angular Developer'],
    ['Vue.js written with its dot', 'Vue.js Developer'],
    ['a language for frontend', 'TypeScript Engineer'],
    ['UI for frontend', 'UI Engineer'],
  ])('matches %s', (_, title) => {
    expect(matchRole(title, roles)).toBe('Frontend Engineer');
  });

  it('answers the first role that matches', () => {
    expect(matchRole('Staff Forward Deployed Engineer, EMEA', roles)).toBe(
      'Forward Deployed Engineer',
    );
  });

  it('is null for a title that is none of my roles', () => {
    expect(matchRole('Backend Engineer', roles)).toBeNull();
    // React Native is mobile
    expect(matchRole('React Native Developer', roles)).toBeNull();
    expect(matchRole('Node.js Developer', roles)).toBeNull();
    expect(matchRole('Node JS Developer', roles)).toBeNull();
    expect(matchRole('Account Executive', roles)).toBeNull();
  });

  it('needs the role words together, not scattered over the title', () => {
    expect(
      matchRole('Product Security Engineer', ['Product Engineer']),
    ).toBeNull();
  });

  it('keeps lead and head: they are the role', () => {
    expect(matchRole('Tech Support Specialist', ['Tech Lead'])).toBeNull();
    expect(matchRole('Product Manager', ['Head of Product'])).toBeNull();
    expect(matchRole('Head of Product, EMEA', ['Head of Product'])).toBe(
      'Head of Product',
    );
  });

  it('ignores a remark in brackets', () => {
    expect(
      matchRole('Product Manager (ex-product engineer)', ['Product Engineer']),
    ).toBeNull();
  });

  it('is undefined while I have no target roles: no title is off target', () => {
    expect(matchRole('Account Executive', [])).toBeUndefined();
  });
});
