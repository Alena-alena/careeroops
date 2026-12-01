import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { ExtractionService } from '../ai/extraction.service.js';
import { MatchingService } from '../matching/matching.service.js';
import {
  ProfileRepository,
  StaleProfileError,
  UnknownFactError,
} from './profile.repository.js';
import { normalizeSkill, SKILL_DICTIONARY, skillKey } from './skills.js';

// How much a profile holds: the page's save and accepting a suggestion
// (SuggestionsService) keep to the same limits
export const PROFILE_LIMITS = { facts: 200, skills: 300, roles: 20 };

const skillName = z.string().trim().min(1).max(60).transform(normalizeSkill);
const salary = z.number().int().min(0).max(10_000_000).nullable();

// The whole profile, as the page edited it, and the version it started from
const profileBody = z.object({
  version: z.number().int().min(0),
  currency: z.enum(['EUR', 'USD']),
  workModes: z.array(z.enum(['remote', 'hybrid', 'office'])).max(3),
  countries: z.array(z.string().trim().min(1).max(60)).max(60),
  language: z.string().trim().min(1).max(40),
  facts: z
    .array(
      z.object({
        id: z.number().int().positive().optional(),
        kind: z.enum([
          'role',
          'project',
          'achievement',
          'education',
          'certification',
          'language',
        ]),
        text: z.string().trim().min(10).max(2_000),
        // A role's project, printed on resumes as written; optional so an
        // older page's save still goes through
        about: z.string().trim().max(1_000).default(''),
        skills: z.array(skillName).max(20),
      }),
    )
    .max(PROFILE_LIMITS.facts),
  skills: z
    .array(
      z.object({
        name: skillName,
        level: z.enum(['strong', 'some', 'learning']),
      }),
    )
    .max(PROFILE_LIMITS.skills),
  roles: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        level: z.string().trim().min(1).max(40),
        minSalary: salary,
        targetSalary: salary,
        note: z.string().trim().max(300).nullable(),
      }),
    )
    .max(PROFILE_LIMITS.roles),
});

@Controller()
export class ProfileController {
  constructor(
    private readonly profiles: ProfileRepository,
    private readonly matching: MatchingService,
    private readonly extraction: ExtractionService,
  ) {}

  // My profile; version 0 and empty lists before the first save
  @Get('profile')
  get() {
    return this.profiles.get();
  }

  // Saves the whole profile and answers it with its new version. 409
  // profile_stale when another save came after the page loaded; 400 for a
  // skill listed twice (React and React.js are one).
  @Put('profile')
  async save(@Body({ schema: profileBody }) body: z.infer<typeof profileBody>) {
    const { version, ...input } = body;
    // By the same key the dictionary matches on, so "Data Viz" and
    // "data-viz" are one skill even when the dictionary doesn't know it
    const keys = input.skills.map((s) => skillKey(s.name));
    const twice = input.skills.find(
      (s, i) => keys.indexOf(skillKey(s.name)) !== i,
    );
    if (twice) {
      throw new BadRequestException(
        `${twice.name} is listed twice in your skills`,
      );
    }
    // A fact's skills, deduplicated after normalising
    const facts = input.facts.map((f) => ({
      ...f,
      skills: [...new Set(f.skills)],
    }));
    try {
      const saved = await this.profiles.save({ ...input, facts }, version);
      // Every job's fit counted again before answering, so the feed the
      // page goes to next shows scores for this version. Code only, free;
      // a failure is logged and the next refresh catches up.
      await this.matching.refresh();
      // A new target role can let jobs past the title filter: the model
      // reads them in the background, the answer doesn't wait
      void this.extraction.refresh();
      return saved;
    } catch (err) {
      if (err instanceof StaleProfileError) {
        throw new ConflictException({
          code: 'profile_stale',
          message:
            'Your profile was saved somewhere else since this page loaded. Reload to see it, then make your change again.',
        });
      }
      if (err instanceof UnknownFactError) {
        throw new BadRequestException({
          code: 'unknown_fact',
          message:
            'A fact you edited no longer exists. Reload to see the saved profile.',
        });
      }
      throw err;
    }
  }

  // The skill dictionary: names and the spellings each stands for
  @Get('skills')
  skills() {
    return SKILL_DICTIONARY;
  }
}
