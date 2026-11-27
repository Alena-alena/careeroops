import {
  locationFit,
  workModeOf,
  type LocationFit,
  type WorkMode,
} from './places.js';
import { postingSkillFinder } from './posting-skills.js';
import { matchRole } from './roles.js';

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
};

// Raised whenever the counting changes (weights, places, the skill or role
// rules): every row counted by an older version is counted again
export const MATCHER_VERSION = 1;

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
    const location = locationFit(job.locationRaw, profile.countries);
    const workMode = workModeOf(job.title, job.locationRaw);
    const role = matchRole(job.title, profile.roles);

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
    };
  };
}
