import { type JobFacts, matcher, type MatchProfile } from './score.js';

const profile: MatchProfile = {
  skills: [
    { name: 'TypeScript', level: 'strong' },
    { name: 'React', level: 'some' },
    { name: 'Python', level: 'learning' },
  ],
  countries: ['Poland'],
  workModes: ['remote'],
  roles: ['Frontend Engineer'],
};

const job = (
  over: Partial<{
    title: string;
    locationRaw: string | null;
    descriptionText: string | null;
  }> = {},
) => ({
  title: 'Frontend Engineer',
  locationRaw: 'Remote · Poland',
  descriptionText: 'TypeScript and React.',
  ...over,
});

describe('matcher', () => {
  const score = matcher(profile);

  it('weighs skills by my level: strong counts whole, some half', () => {
    // Skills (1 + 0.5) / 2 of 70, location 15, work format 15
    expect(score(job())).toMatchObject({
      score: Math.round(70 * 0.75 + 15 + 15),
      location: 'fits',
      workMode: 'remote',
      role: 'Frontend Engineer',
      filteredBy: null,
      skills: [
        { name: 'TypeScript', level: 'strong' },
        { name: 'React', level: 'some' },
      ],
    });
  });

  it('counts a skill I am learning, and one I lack, as gaps', () => {
    const m = score(job({ descriptionText: 'Python and Go' }));
    expect(m.skills).toEqual([
      { name: 'Python', level: 'learning' },
      { name: 'Go', level: null },
    ]);
    expect(m.score).toBe(30);
  });

  it('counts skills half when the posting names none it knows', () => {
    expect(score(job({ descriptionText: 'Nice people.' })).score).toBe(
      35 + 15 + 15,
    );
  });

  it('sets a job outside my countries aside by the location rule', () => {
    const m = score(job({ locationRaw: 'Remote · US only' }));
    expect(m).toMatchObject({ location: 'no', filteredBy: 'location' });
    expect(m.score).toBe(Math.round(70 * 0.75 + 0 + 15));
  });

  it('sets a title off my target roles aside by the role rule', () => {
    expect(score(job({ title: 'Account Executive' }))).toMatchObject({
      role: null,
      filteredBy: 'role',
    });
  });

  it('counts a work format I did not pick as zero, and an unstated one half', () => {
    expect(score(job({ locationRaw: 'Hybrid · Warsaw' })).score).toBe(
      Math.round(52.5 + 15 + 0),
    );
    expect(score(job({ locationRaw: 'Warsaw' })).score).toBe(
      Math.round(52.5 + 15 + 7.5),
    );
  });

  it('filters by nothing while the profile has no countries and no roles', () => {
    const open = matcher({ ...profile, countries: [], roles: [] });
    expect(
      open(job({ title: 'Account Executive', locationRaw: 'US' })),
    ).toMatchObject({
      location: null,
      filteredBy: null,
      role: null,
    });
  });
});

describe('matcher with the model reading', () => {
  const facts = (over: Partial<JobFacts> = {}): JobFacts => ({
    allowedCountries: [],
    allowedRegions: [],
    workMode: 'unstated',
    salary: null,
    ...over,
  });
  const score = matcher(profile);

  it('takes the countries the text allows over a wider location line', () => {
    // The line says Poland; the text says Baltic citizens only
    expect(
      score({
        ...job(),
        facts: facts({ allowedRegions: ['Baltics'] }),
      }),
    ).toMatchObject({ location: 'no', filteredBy: 'location' });
    // The line names nothing; the text allows the EU
    expect(
      score({
        ...job({ locationRaw: 'Remote' }),
        facts: facts({ allowedRegions: ['EU'] }),
      }).location,
    ).toBe('fits');
  });

  it('reads a country written another way, and a region put among countries', () => {
    expect(
      score({ ...job(), facts: facts({ allowedCountries: ['Polska'] }) })
        .location,
    ).toBe('fits');
    expect(
      score({
        ...job({ locationRaw: 'Remote' }),
        facts: facts({ allowedCountries: ['Europe'] }),
      }).location,
    ).toBe('fits');
  });

  it('reads a country the list doesn’t know as not mine, a stray word as nothing', () => {
    expect(
      score({
        ...job({ locationRaw: null }),
        facts: facts({ allowedCountries: ['Atlantis'] }),
      }),
    ).toMatchObject({ location: 'no', filteredBy: 'location' });
    expect(
      score({
        ...job({ locationRaw: 'Remote' }),
        facts: facts({ allowedCountries: ['Remote'] }),
      }).location,
    ).toBe('unclear');
  });

  it('lets an office or hybrid job fit only in a country of mine it names', () => {
    const onSite = matcher({ ...profile, workModes: ['remote', 'hybrid'] });
    // A region is no promise for an office in London
    expect(
      onSite({
        ...job({ locationRaw: 'Hybrid - London' }),
        facts: facts({ allowedRegions: ['EMEA'], workMode: 'hybrid' }),
      }),
    ).toMatchObject({ location: 'no', filteredBy: 'location' });
    // An office in a city of mine
    expect(
      onSite({
        ...job({ locationRaw: 'Warsaw' }),
        facts: facts({ workMode: 'office' }),
      }).location,
    ).toBe('fits');
    // Nothing named: unclear until the model reads it, then not mine
    expect(onSite(job({ locationRaw: 'Hybrid' })).location).toBe('unclear');
    expect(
      onSite({
        ...job({ locationRaw: 'Hybrid' }),
        facts: facts({ workMode: 'hybrid' }),
      }).location,
    ).toBe('no');
    // Remote with a region still fits
    expect(
      onSite({
        ...job({ locationRaw: 'Remote' }),
        facts: facts({ allowedRegions: ['EMEA'], workMode: 'remote' }),
      }).location,
    ).toBe('fits');
  });

  it('never hides a job on a name it does not know', () => {
    // A stray word: the location line decides
    expect(
      score({ ...job(), facts: facts({ allowedCountries: ['Remote'] }) }),
    ).toMatchObject({ location: 'fits', filteredBy: null });
    // Known names decide, unknown ones are left out
    expect(
      score({
        ...job(),
        facts: facts({ allowedCountries: ['Atlantis', 'Germany'] }),
      }).location,
    ).toBe('no');
  });

  it('falls back to the location line when the reading names no place', () => {
    expect(score({ ...job(), facts: facts() }).location).toBe('fits');
  });

  it('takes the work format it read, unless it says unstated', () => {
    expect(
      score({ ...job(), facts: facts({ workMode: 'hybrid' }) }).workMode,
    ).toBe('hybrid');
    expect(score({ ...job(), facts: facts() }).workMode).toBe('remote');
  });

  it('keeps the pay as written, per year in its own currency', () => {
    const m = score({
      ...job(),
      facts: facts({
        salary: { min: 2000, max: 3000, currency: 'PLN', period: 'month' },
      }),
    });
    expect(m.salary).toEqual({
      min: 2000,
      max: 3000,
      currency: 'PLN',
      period: 'month',
      yearlyMin: 24_000,
      yearlyMax: 36_000,
    });
  });

  it('is the old count without a reading', () => {
    expect(score({ ...job(), facts: null })).toEqual(score(job()));
    expect(score(job()).salary).toBeNull();
  });
});
