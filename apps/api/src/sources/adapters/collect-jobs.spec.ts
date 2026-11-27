import { withWorkMode } from './collect-jobs.js';

describe('withWorkMode', () => {
  it.each([
    ['Europe', 'Remote', 'Europe (Remote)'],
    ['Berlin', 'hybrid', 'Berlin (Hybrid)'],
    // Already said: not repeated
    ['Remote - EU', 'Remote', 'Remote - EU'],
    // On-site and unknown add nothing
    ['London', 'OnSite', 'London'],
    ['London', 'unspecified', 'London'],
    [null, 'Remote', 'Remote'],
    [null, null, null],
  ])('%s + %s -> %s', (location, mode, expected) => {
    expect(withWorkMode(location, mode)).toBe(expected);
  });
});
