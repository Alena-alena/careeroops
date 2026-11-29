import { lowestMinimums } from './matching.service.js';

describe('lowestMinimums', () => {
  it('keeps the lowest minimum of roles that share a title', () => {
    expect(
      lowestMinimums([
        { title: 'Frontend Engineer', minSalary: 80_000 },
        { title: 'Frontend Engineer', minSalary: 50_000 },
        { title: 'Data Engineer', minSalary: 70_000 },
      ]),
    ).toEqual({ 'Frontend Engineer': 50_000, 'Data Engineer': 70_000 });
  });

  it('has no minimum for a title when any of its roles has none', () => {
    expect(
      lowestMinimums([
        { title: 'Frontend Engineer', minSalary: 80_000 },
        { title: 'Frontend Engineer', minSalary: null },
      ]),
    ).toEqual({ 'Frontend Engineer': null });
  });
});
