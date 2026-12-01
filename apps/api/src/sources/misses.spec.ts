import { companyOf, nameKey } from './misses.repository.js';

describe('nameKey', () => {
  it('compares names by letters and digits, without a legal form', () => {
    for (const name of [
      'Scale AI',
      'scale-ai',
      'ScaleAI Inc.',
      'Scale AI, LLC',
    ]) {
      expect(nameKey(name)).toBe('scaleai');
    }
    expect(nameKey('Netlify, Inc.')).toBe('netlify');
    expect(nameKey('Personio GmbH')).toBe('personio');
  });

  it('keeps a word that only ends like a legal form', () => {
    expect(nameKey('Disco')).toBe('disco');
  });
});

describe('companyOf', () => {
  const miss = (
    input: string,
    provider: 'greenhouse' | 'himalayas' | null = null,
    boardId: string | null = null,
  ) => ({
    input,
    provider,
    boardId,
  });

  it('takes a board link by its board id', () => {
    expect(
      companyOf(miss('https://jobs.lever.co/plaid', 'greenhouse', 'plaid')),
    ).toBe('plaid');
  });

  it('takes a site by its main label', () => {
    expect(companyOf(miss('https://careers.stripe.com/jobs'))).toBe('stripe');
    expect(companyOf(miss('www.notion.so'))).toBe('notion');
    expect(companyOf(miss('n8n.io'))).toBe('n8n');
  });

  it('takes a name as typed', () => {
    expect(companyOf(miss('  Scale AI '))).toBe('scaleai');
  });

  it('never names a company after a job-site search', () => {
    expect(companyOf(miss('react search', 'himalayas', 'q=react'))).toBe(
      'reactsearch',
    );
  });
});
