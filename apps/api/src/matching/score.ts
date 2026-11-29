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
import {
  belowMinimum,
  inMyCurrency,
  type PostingSalary,
  type SalaryView,
} from './salary.js';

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
  // the pay as written and per year in my currency, and whether even its
  // top is below the minimum of the target role the title matches
  salary: SalaryView | null;
  belowMin: boolean | null;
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
  // Salaries are compared in this currency; a role's minimum is yearly and
  // gross, as the profile page asks (absent: no salary rules)
  currency?: string;
  minSalaries?: Record<string, number | null>;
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
export const MATCHER_VERSION = 2;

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
// a country it wrote another way ("Polska", "USA") is looked up, one we
// don't know stays as written (it can't be mine, but it still restricts
// the job); a region is expanded, and one we don't know is left out
function countriesOf(facts: JobFacts): string[] {
  const countries = facts.allowedCountries.flatMap((c) => {
    const found = placesIn(c).flatMap((p) => p.countries);
    return found.length ? found : [c];
  });
  const regions = facts.allowedRegions.flatMap((r) =>
    placesIn(r).flatMap((p) => p.countries),
  );
  return [...new Set([...countries, ...regions])];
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
    const location = placesByAi
      ? countriesFit(aiPlaces, profile.countries)
      : locationFit(job.locationRaw, profile.countries);
    const modeByAi = facts !== null && facts.workMode !== 'unstated';
    const workMode = modeByAi
      ? (facts.workMode as WorkMode)
      : workModeOf(job.title, job.locationRaw);
    const role = matchRole(job.title, profile.roles);
    const salary =
      facts?.salary && profile.currency
        ? inMyCurrency(facts.salary, profile.currency)
        : null;
    const belowMin = belowMinimum(
      salary,
      role ? (profile.minSalaries?.[role] ?? null) : null,
    );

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
      belowMin,
    };
  };
}
