import {
  countriesFit,
  locationFit,
  placesIn,
  workModeOf,
  type LocationFit,
  type WorkMode,
} from './places.js';
import { postingSkillFinder } from './posting-skills.js';
import { matchRole } from './roles.js';
import { perYear, type PostingSalary, type StoredSalary } from './salary.js';

export type SkillLevel = 'strong' | 'some' | 'learning';

// What code knows about how a job fits me, without AI
export type Match = {
  // 0–100: skills 70, location 15, work format 15
  score: number;
  location: LocationFit | null;
  workMode: WorkMode | null;
  // The skills the posting names, in its order, with my level of each (null:
  // I don't have it)
  skills: { name: string; level: SkillLevel | null }[];
  // The target role the title matches; null for none (or no roles set)
  role: string | null;
  // Why a rule set the job aside: it is outside my countries, or the title
  // is none of my target roles. Null when no rule did.
  filteredBy: 'location' | 'role' | null;
  // From the model's reading (M6), null without one or when it gave none:
  // the pay as written and per year in its own currency. The feed converts
  // it to mine and compares it with my minimum at read time, by the day's
  // rates
  salary: StoredSalary | null;
};

// What the model read out of the job (job_extractions), as far as the fit
// uses it
export type JobFacts = {
  allowedCountries: string[];
  allowedRegions: string[];
  workMode: WorkMode | 'unstated';
  salary: PostingSalary | null;
};

export type MatchProfile = {
  skills: { name: string; level: SkillLevel }[];
  countries: string[];
  workModes: WorkMode[];
  roles: string[];
};

export type MatchJob = {
  title: string;
  locationRaw: string | null;
  descriptionText: string | null;
  // The model's reading of this content, when there is one
  facts?: JobFacts | null;
};

// Raised whenever the counting changes (weights, places, the skill or role
// rules): every row counted by an older version is counted again
// 2: the model's reading refines the location, work format and pay (M6)
// 3: "Baltic States" and "Baltic countries" read as the Baltics
// 4: an office or hybrid job fits only in a country of mine it names; a
//    country the model names that the list doesn't know is not mine; more
//    countries, US states and cities; a frontend framework in a title
//    ("Angular Developer") is a frontend role
// 5: Europe outside the EU (Moldova, North Macedonia, Albania…), Canada's
//    provinces, more Israeli cities, North Africa and "NAMER": a job
//    remote in one of them doesn't fit, it isn't "unclear"
export const MATCHER_VERSION = 5;

const WEIGHT = { skills: 70, location: 15, workMode: 15 };

// A required skill at "learning" is a gap, at "some" half a match (the
// profile page says so next to the levels)
const CREDIT: Record<SkillLevel, number> = {
  strong: 1,
  some: 0.5,
  learning: 0,
};

// Unknown counts half: a posting that doesn't say, or a profile that hasn't
// said, neither helps nor hurts
const UNKNOWN = 0.5;

// The countries the model's reading allows, in the names the profile uses:
// a country written another way ("Polska", "USA") or a region is looked up
// and expanded. A name we don't know is left out: it may be a stray word
// ("Remote", "EMEA time zones") as much as a country, and hiding a job on
// a guess is worse than showing it. Nothing known left: the location line
// decides.
function countriesOf(facts: JobFacts): string[] {
  return [
    ...new Set(
      [...facts.allowedCountries, ...facts.allowedRegions].flatMap((name) =>
        placesIn(name).flatMap((p) => p.countries),
      ),
    ),
  ];
}

// A name the model put among the countries that may be a country: not a
// stray word for no place ("Remote", "Anywhere", "N/A")
const namesCountry = (name: string) =>
  name.trim() !== '' &&
  !/^(remote|anywhere|global|worldwide|any|none|n\/?a|not stated|unspecified)$/i.test(
    name.trim(),
  );

// An office or hybrid job against my countries: fits when it names one of
// them as a country (the model's countries, the location line's places that
// are countries), no when it names other places, unclear when nothing names
// a place and the model hasn't read it yet
function onSite(
  job: MatchJob,
  facts: JobFacts | null,
  myCountries: string[],
): LocationFit {
  const named = [
    ...(facts?.allowedCountries ?? []).flatMap((c) => placesIn(c)),
    ...(job.locationRaw ? placesIn(job.locationRaw) : []),
  ];
  const countries = named.filter((p) => !p.region).flatMap((p) => p.countries);
  const mine = new Set(myCountries);
  if (countries.some((c) => mine.has(c))) return 'fits';
  if (named.length || facts?.allowedCountries.some(namesCountry)) return 'no';
  return facts ? 'no' : 'unclear';
}

// Builds the scorer once for a profile; it then scores any number of jobs
export function matcher(profile: MatchProfile): (job: MatchJob) => Match {
  const levels = new Map(profile.skills.map((s) => [s.name, s.level]));
  const findSkills = postingSkillFinder(profile.skills.map((s) => s.name));
  const modes = new Set(profile.workModes);

  return (job) => {
    const skills = findSkills(`${job.title}\n${job.descriptionText ?? ''}`).map(
      (name) => ({
        name,
        level: levels.get(name) ?? null,
      }),
    );
    const facts = job.facts ?? null;
    // The model's places, when they name any we know: it reads "must be
    // based in the EU" in the text, which the location line may not say.
    // Otherwise (none named, "Remote" alone) the location line decides.
    const aiPlaces = facts ? countriesOf(facts) : [];
    const placesByAi = aiPlaces.length > 0;
    const modeByAi = facts !== null && facts.workMode !== 'unstated';
    const workMode = modeByAi
      ? (facts.workMode as WorkMode)
      : workModeOf(job.title, job.locationRaw);
    let location = placesByAi
      ? countriesFit(aiPlaces, profile.countries)
      : locationFit(job.locationRaw, profile.countries);
    // The model named countries, none of them one we know ("Kuwait" before
    // the list had it), and the location line names nothing either: those
    // are countries all the same, and none of them is mine
    if (
      location === 'unclear' &&
      facts?.allowedCountries.some(namesCountry) &&
      !placesByAi
    ) {
      location = 'no';
    }
    // In an office, some days or every day, I must live there: a region
    // ("EMEA", "Europe") is no promise for an office in London, so only a
    // country of mine the job names counts. Read by the model and naming
    // no place at all, it can't be one of mine either
    if (location !== null && (workMode === 'hybrid' || workMode === 'office')) {
      location = onSite(job, facts, profile.countries);
    }
    const role = matchRole(job.title, profile.roles);
    const salary = facts?.salary ? perYear(facts.salary) : null;

    const skillPart = skills.length
      ? skills.reduce((sum, s) => sum + (s.level ? CREDIT[s.level] : 0), 0) /
        skills.length
      : UNKNOWN;
    const locationPart =
      location === 'fits' ? 1 : location === 'no' ? 0 : UNKNOWN;
    const modePart =
      !workMode || !modes.size ? UNKNOWN : modes.has(workMode) ? 1 : 0;
    const score = Math.round(
      WEIGHT.skills * skillPart +
        WEIGHT.location * locationPart +
        WEIGHT.workMode * modePart,
    );

    return {
      score,
      location,
      workMode,
      skills,
      role: role ?? null,
      filteredBy:
        location === 'no' ? 'location' : role === null ? 'role' : null,
      salary,
    };
  };
}
