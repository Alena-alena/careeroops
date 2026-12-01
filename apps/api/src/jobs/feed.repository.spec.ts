import { distinctCopies } from './feed.repository.js';

describe('distinctCopies', () => {
  it('links each other page once, never the job’s own link again', () => {
    const own = 'https://himalayas.app/companies/yozmatech/jobs/senior-angular';
    const lever = 'https://jobs.lever.co/yozmatech/1';
    expect(
      distinctCopies(own, [
        { provider: 'himalayas', applyUrl: own },
        { provider: 'himalayas', applyUrl: own },
        { provider: 'lever', applyUrl: lever },
        { provider: 'remotive', applyUrl: lever },
      ]),
    ).toEqual([{ provider: 'lever', applyUrl: lever }]);
  });
});
