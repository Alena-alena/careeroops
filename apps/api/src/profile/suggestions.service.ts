import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { StorageDisk, StorageFileNotFoundError } from '@nestjs/storage';
import { z } from 'zod';
import { aiHttpError } from '../ai/ai-http.js';
import { AiService, type CvEstimate, type CvInput } from '../ai/ai.service.js';
import { ExtractionService } from '../ai/extraction.service.js';
import {
  draftFactSchema,
  draftRoleSchema,
  draftSkillSchema,
  type DraftFact,
  type DraftRole,
  type DraftSkill,
} from '../ai/extraction.js';
import { MatchingService } from '../matching/matching.service.js';
import { CvsRepository } from './cvs.repository.js';
import { PROFILE_LIMITS } from './profile.controller.js';
import {
  ProfileRepository,
  StaleProfileError,
  type ProfileInput,
  type ProfileView,
} from './profile.repository.js';
import { normalizeSkill } from './skills.js';
import {
  SuggestionsRepository,
  type SuggestionView,
} from './suggestions.repository.js';
import {
  newSuggestions,
  roleKey,
  skillItemKey,
  type SuggestionKind,
} from './suggestions.js';

// What I may change before accepting: the same shape as the draft, with
// the profile's own limits (a fact of 10–2,000 characters, as the profile
// page asks)
export const editedData: Record<SuggestionKind, z.ZodType> = {
  fact: draftFactSchema.extend({
    text: z.string().trim().min(10).max(2_000),
  }),
  skill: draftSkillSchema,
  role: draftRoleSchema,
};

export type AnalyseResult = {
  // What this CV added, now pending
  added: SuggestionView[];
  // Items the profile already has, and items suggested before (pending,
  // accepted or rejected): not added again
  inProfile: number;
  suggestedBefore: number;
  costUsd: number;
  spentThisMonthUsd: number;
  budgetUsd: number;
};

// A save that lost the race to another save is tried again on the newer
// profile this many times
const SAVE_ATTEMPTS = 3;

// My CVs read into suggestions for the profile (M7), and my decision on
// each. The model's draft never writes the profile: it lands as pending
// suggestions, and only accepting one writes that one item, through the
// same save the profile page uses. Confirmed facts are never changed or
// removed here.
@Injectable()
export class SuggestionsService {
  private readonly logger = new Logger(SuggestionsService.name);

  constructor(
    private readonly ai: AiService,
    private readonly cvs: CvsRepository,
    private readonly disk: StorageDisk,
    private readonly profiles: ProfileRepository,
    private readonly suggestions: SuggestionsRepository,
    private readonly matching: MatchingService,
    private readonly extraction: ExtractionService,
  ) {}

  // What reading this CV would cost, before I spend it
  async estimate(cvId: number): Promise<CvEstimate> {
    const input = await this.input(cvId);
    try {
      return await this.ai.estimateCv(input);
    } catch (err) {
      throw aiHttpError(err);
    }
  }

  async analyse(cvId: number): Promise<AnalyseResult> {
    const input = await this.input(cvId);
    let parsed;
    try {
      parsed = await this.ai.parseCv(input);
    } catch (err) {
      throw aiHttpError(err);
    }
    // A new read of this CV replaces what its earlier read left pending:
    // the same CV would otherwise suggest each fact twice, worded twice
    await this.suggestions.remove({ cvId });
    // Compared with the profile as it is now, not as it was sent: a save
    // during the call may have added an item
    const [profile, earlier] = await Promise.all([
      this.profiles.get(),
      this.suggestions.factTexts(),
    ]);
    const { items, inProfile, suggestedBefore } = newSuggestions(
      parsed.draft,
      profile,
      earlier,
    );
    const added = await this.suggestions.add(cvId, parsed.callId, items);
    return {
      added,
      inProfile,
      suggestedBefore: suggestedBefore + items.length - added.length,
      costUsd: parsed.costUsd,
      ...(await this.ai.budget()),
    };
  }

  list(): Promise<SuggestionView[]> {
    return this.suggestions.list('pending');
  }

  // Writes the item into the profile, as I edited it if I did. A skill or
  // role the profile already has (added by hand meanwhile) is left as it
  // is: the suggestion is accepted, and the profile unchanged.
  async accept(
    id: number,
    edited?: unknown,
  ): Promise<{ suggestion: SuggestionView; profile: ProfileView }> {
    const suggestion = await this.pending(id);
    // Checked against the profile's limits whether I edited it or not: a
    // draft fact shorter than the profile takes ("English") would be saved
    // here and then refused by the next save on the profile page
    const checked = editedData[suggestion.kind].safeParse(
      edited === undefined ? suggestion.data : edited,
    );
    if (!checked.success) {
      throw new BadRequestException({
        code: 'validation_failed',
        message: `Edit it before accepting: ${checked.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ')}`,
      });
    }
    const data = checked.data as DraftFact | DraftSkill | DraftRole;
    if (!(await this.suggestions.decide(id, 'accepted', data))) {
      throw decided(id);
    }
    let profile: ProfileView;
    try {
      profile = await this.apply(suggestion.kind, data);
    } catch (err) {
      await this.suggestions.undo(id, suggestion.data);
      throw err;
    }
    // As after a save on the profile page: the fit counted again, then the
    // model reads the jobs a new target role lets in
    await this.matching.refresh();
    void this.extraction.refresh();
    return {
      suggestion: { ...suggestion, data, status: 'accepted' },
      profile,
    };
  }

  async reject(id: number): Promise<SuggestionView> {
    const suggestion = await this.pending(id);
    if (!(await this.suggestions.decide(id, 'rejected'))) throw decided(id);
    return { ...suggestion, status: 'rejected' };
  }

  // Takes a pending suggestion off the list without a verdict: a later read
  // may suggest it again (Reject is the one that remembers). 404 for no
  // such suggestion, 409 suggestion_decided once accepted or rejected
  async remove(id: number): Promise<void> {
    await this.pending(id);
    if (!(await this.suggestions.remove({ id }))) throw decided(id);
  }

  // Every pending suggestion of a kind, for clearing what is left once the
  // useful ones are accepted. Answers how many went
  async removeAll(kind: SuggestionKind): Promise<{ removed: number }> {
    return { removed: await this.suggestions.remove({ kind }) };
  }

  private async apply(
    kind: SuggestionKind,
    data: DraftFact | DraftSkill | DraftRole,
  ): Promise<ProfileView> {
    for (let attempt = 1; ; attempt++) {
      const current = await this.profiles.get();
      const input: ProfileInput = {
        currency: current.currency,
        workModes: current.workModes,
        countries: current.countries,
        language: current.language,
        facts: current.facts,
        skills: current.skills,
        roles: current.roles.map(({ id: _id, ...role }) => role),
      };
      if (kind === 'fact') {
        const fact = data as DraftFact;
        input.facts = [
          ...input.facts,
          {
            kind: fact.kind,
            text: fact.text.trim(),
            skills: [...new Set(fact.skills.map(normalizeSkill))],
          },
        ];
      } else if (kind === 'skill') {
        const skill = data as DraftSkill;
        const key = skillItemKey(skill.name);
        if (current.skills.some((s) => skillItemKey(s.name) === key)) {
          return current;
        }
        input.skills = [
          ...input.skills,
          { name: normalizeSkill(skill.name), level: skill.level },
        ];
      } else {
        const role = data as DraftRole;
        if (
          current.roles.some((r) => roleKey(r.title) === roleKey(role.title))
        ) {
          return current;
        }
        input.roles = [
          ...input.roles,
          {
            title: role.title,
            level: role.level,
            minSalary: null,
            targetSalary: null,
            note: null,
          },
        ];
      }
      const full = (
        Object.keys(PROFILE_LIMITS) as (keyof typeof PROFILE_LIMITS)[]
      ).find((list) => input[list].length > PROFILE_LIMITS[list]);
      if (full) {
        throw new ConflictException({
          code: 'profile_full',
          message: `Your profile already has ${PROFILE_LIMITS[full]} ${full}, the most it holds: remove one on the profile page first`,
        });
      }
      try {
        return await this.profiles.save(input, current.version);
      } catch (err) {
        if (err instanceof StaleProfileError && attempt < SAVE_ATTEMPTS) {
          this.logger.debug(
            `Profile saved meanwhile, trying again (${attempt})`,
          );
          continue;
        }
        throw err;
      }
    }
  }

  private async pending(id: number): Promise<SuggestionView> {
    const suggestion = await this.suggestions.get(id);
    if (!suggestion) throw new NotFoundException(`Suggestion ${id} not found`);
    if (suggestion.status !== 'pending') throw decided(id);
    return suggestion;
  }

  // The file and what the profile already has
  private async input(cvId: number): Promise<CvInput> {
    const cv = await this.cvs.get(cvId);
    if (!cv) throw new NotFoundException(`CV ${cvId} not found`);
    const [pdf, profile] = await Promise.all([
      this.disk.getBuffer(cv.storageKey).catch((err: unknown) => {
        // The row outlived its file (a storage folder not restored with
        // the database): say so instead of a 500
        if (err instanceof StorageFileNotFoundError) {
          throw new ConflictException({
            code: 'cv_file_missing',
            message: `The file of ${cv.filename} is missing from storage: delete this CV and upload it again`,
          });
        }
        throw err;
      }),
      this.profiles.get(),
    ]);
    return {
      pdf,
      existingFacts: profile.facts.map((f) => ({
        id: f.id,
        kind: f.kind,
        text: f.text,
      })),
      existingSkills: profile.skills.map((s) => s.name),
      existingRoles: profile.roles.map((r) => r.title),
    };
  }
}

const decided = (id: number) =>
  new ConflictException({
    code: 'suggestion_decided',
    message: `Suggestion ${id} was already accepted or rejected`,
  });
