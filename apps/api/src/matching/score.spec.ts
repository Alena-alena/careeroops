import { matcher, type MatchProfile } from './score.js';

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
