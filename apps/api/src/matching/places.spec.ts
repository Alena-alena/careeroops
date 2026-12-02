import { locationFit, workModeOf } from './places.js';

describe('locationFit', () => {
  const mine = ['Poland', 'Germany'];

  it.each([
    ['my country by name', 'Remote · Poland, Germany'],
    ['a city in my country', 'Hybrid · Warsaw'],
    ['the local name with accents', 'Kraków, Polska'],
    ['a city with letters that have no accent to strip', 'Hybrid · Łódź'],
    ['Wrocław', 'Wrocław'],
    ['a region that covers my country', 'Remote (Europe)'],
    ['the EU in capitals', 'Remote · EU'],
    ['EMEA', 'Remote · EMEA'],
    ['a time zone of my region', 'Remote, CET ±2h'],
    ['anywhere', 'Anywhere in the world'],
    ['one of several places', 'New York; Berlin'],
  ])('fits for %s', (_, raw) => {
    expect(locationFit(raw, mine)).toBe('fits');
  });

  it.each(['Baltics', 'Baltic States', 'Baltic countries'])(
    'reads "%s" as Estonia, Latvia and Lithuania',
    (raw) => {
      expect(locationFit(raw, ['Latvia'])).toBe('fits');
      expect(locationFit(raw, ['Poland'])).toBe('no');
    },
  );

  it.each([
    ['another country only', 'Remote · US only'],
    ['a city elsewhere', 'London, UK'],
    ['a region without my countries', 'Remote - LATAM'],
    ['North America', 'Remote (North America)'],
  ])("doesn't fit for %s", (_, raw) => {
    expect(locationFit(raw, mine)).toBe('no');
  });

  it.each([
    ['plain Remote', 'Remote'],
    ['an empty line', ''],
    ['no line', null],
    ['a city the list does not know', 'Springfield'],
  ])('is unclear for %s', (_, raw) => {
    expect(locationFit(raw, mine)).toBe('unclear');
  });

  it.each([
    ['a US city and state code', 'Foster City, CA'],
    ['Washington with a comma', 'Washington, DC'],
    ['a US state by name', 'Remote - California'],
    ['a Gulf country', 'Doha, Qatar'],
    ['an Asian country', 'Taipei, Taiwan'],
    ['an Indian city', 'Gurugram'],
    // Found as "unclear" in the feed (2 Dec 2026)
    ['remote in Moldova', 'Chișinău, Moldova (Remote)'],
    ['remote in North Macedonia', 'Skopje, North Macedonia (Remote)'],
    ['remote in Albania', 'Tiranë, Albania (Remote)'],
    ['a Canadian province', 'Ontario'],
    ['an Israeli city', 'Herzliya'],
    ['an Algerian city', 'Algiers / Bordj Bou Arréridj'],
    ['North America as NAMER', 'Remote-NAMER'],
  ])('reads %s as a place that isn’t mine', (_, raw) => {
    expect(locationFit(raw, mine)).toBe('no');
  });

  it('does not read ordinary words as places', () => {
    // "us" and "eu" in lower case, "Austin" inside no word, "Georgia" unknown
    expect(locationFit('Join us, remote', mine)).toBe('unclear');
    expect(locationFit('Austinville', mine)).toBe('unclear');
  });

  it('prefers the longer name: Latin America is not the United States', () => {
    expect(locationFit('Latin America', ['United States'])).toBe('no');
  });

  it('is null while I have named no countries', () => {
    expect(locationFit('Remote · Poland', [])).toBeNull();
  });
});

describe('workModeOf', () => {
  it.each([
    ['remote', ['Engineer', 'Remote · EU']],
    ['hybrid', ['Engineer', 'Hybrid · Warsaw']],
    ['hybrid', ['Engineer (Remote or Hybrid)', null]],
    ['office', ['Engineer', 'On-site, Berlin']],
    ['office', ['Engineer', 'Berlin (in office)']],
    [null, ['Engineer', 'Berlin']],
  ] as const)('reads %s', (mode, texts) => {
    expect(workModeOf(...texts)).toBe(mode);
  });
});
