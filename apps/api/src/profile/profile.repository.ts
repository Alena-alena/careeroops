import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import {
  profile,
  profileFacts,
  profileSkills,
  targetRoles,
} from '../db/schema.js';

type Fact = typeof profileFacts.$inferSelect;
type Role = typeof targetRoles.$inferSelect;

export type ProfileView = {
  // 0 before the first save
  version: number;
  updatedAt: Date | null;
  currency: 'EUR' | 'USD';
  workModes: ('remote' | 'hybrid' | 'office')[];
  countries: string[];
  language: string;
  facts: Pick<Fact, 'id' | 'kind' | 'text' | 'about' | 'skills'>[];
  skills: { name: string; level: 'strong' | 'some' | 'learning' }[];
  roles: Omit<Role, 'position'>[];
};

// What a save writes: the whole profile, as the page edited it. A fact with
// an id is that fact edited; one without is new; one missing is deleted.
export type ProfileInput = Omit<
  ProfileView,
  'version' | 'updatedAt' | 'facts' | 'roles'
> & {
  // about may be left out (a CV suggestion, an older caller): none
  facts: (Pick<Fact, 'kind' | 'text' | 'skills'> & {
    id?: number;
    about?: string;
  })[];
  roles: Omit<Role, 'id' | 'position'>[];
};

// The page edited an older version: another tab saved in between
export class StaleProfileError extends Error {}
// A fact id the profile doesn't have (deleted in another tab)
export class UnknownFactError extends Error {}

// The part of the profile the model reads (FitRepository.profile): facts
// in order, skills with their level, target roles with their level. As one
// string, to tell whether a save changed it
export function modelView(
  p: Pick<ProfileView, 'facts' | 'skills' | 'roles'>,
): string {
  return JSON.stringify([
    p.facts.map((f) => [f.kind, f.text, f.about, f.skills]),
    p.skills.map((s) => [s.name, s.level]),
    p.roles.map((r) => [r.title, r.level ?? '']),
  ]);
}

const SKILL_ORDER = sql`array_position(array['strong','some','learning']::skill_level[], ${profileSkills.level})`;

@Injectable()
export class ProfileRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async get(db: Pick<Db, 'select'> = this.db): Promise<ProfileView> {
    const [row] = await db.select().from(profile).where(eq(profile.id, 1));
    const [facts, skills, roles] = await Promise.all([
      db
        .select({
          id: profileFacts.id,
          kind: profileFacts.kind,
          text: profileFacts.text,
          about: profileFacts.about,
          skills: profileFacts.skills,
        })
        .from(profileFacts)
        .orderBy(asc(profileFacts.position), asc(profileFacts.id)),
      db
        .select({ name: profileSkills.name, level: profileSkills.level })
        .from(profileSkills)
        .orderBy(SKILL_ORDER, asc(profileSkills.name)),
      db
        .select({
          id: targetRoles.id,
          title: targetRoles.title,
          level: targetRoles.level,
          minSalary: targetRoles.minSalary,
          targetSalary: targetRoles.targetSalary,
          note: targetRoles.note,
        })
        .from(targetRoles)
        .orderBy(asc(targetRoles.position), asc(targetRoles.id)),
    ]);
    return {
      version: row?.version ?? 0,
      updatedAt: row?.updatedAt ?? null,
      currency: row?.currency ?? 'EUR',
      workModes: row?.workModes ?? [],
      countries: row?.countries ?? [],
      language: row?.language ?? 'English',
      facts,
      skills,
      roles,
    };
  }

  // The whole profile in one transaction, so a failure halfway leaves the
  // saved profile as it was, never half of it. `expectedVersion` is the
  // version the page edited: if another save came in between, nothing is
  // written (StaleProfileError) instead of silently overwriting it.
  async save(
    input: ProfileInput,
    expectedVersion: number,
  ): Promise<ProfileView> {
    return this.db.transaction(async (tx) => {
      // The single row exists from the first save on
      await tx.insert(profile).values({ id: 1 }).onConflictDoNothing();
      // What the model reads, before this save: compared after it
      const before = modelView(await this.get(tx));
      const bumped = await tx
        .update(profile)
        .set({
          version: sql`${profile.version} + 1`,
          currency: input.currency,
          workModes: input.workModes,
          countries: input.countries,
          language: input.language,
          updatedAt: sql`now()`,
        })
        .where(and(eq(profile.id, 1), eq(profile.version, expectedVersion)))
        .returning({ version: profile.version });
      if (bumped.length === 0) throw new StaleProfileError();

      // Facts keep their ids: edited in place, new ones inserted, the rest
      // deleted
      const keep = input.facts.flatMap((f) => (f.id ? [f.id] : []));
      if (keep.length) {
        const known = await tx
          .select({ id: profileFacts.id })
          .from(profileFacts)
          .where(inArray(profileFacts.id, keep));
        if (known.length !== new Set(keep).size) throw new UnknownFactError();
      }
      await tx
        .delete(profileFacts)
        .where(keep.length ? notInArray(profileFacts.id, keep) : undefined);
      for (const [position, fact] of input.facts.entries()) {
        const values = {
          kind: fact.kind,
          text: fact.text,
          // Only a role has a project to describe
          about: fact.kind === 'role' ? (fact.about ?? '') : '',
          skills: fact.skills,
          position,
        };
        if (fact.id) {
          await tx
            .update(profileFacts)
            .set(values)
            .where(eq(profileFacts.id, fact.id));
        } else {
          await tx.insert(profileFacts).values(values);
        }
      }

      // Skills and roles have no ids anyone refers to: replaced whole
      await tx.delete(profileSkills);
      if (input.skills.length)
        await tx.insert(profileSkills).values(input.skills);
      await tx.delete(targetRoles);
      if (input.roles.length) {
        await tx
          .insert(targetRoles)
          .values(input.roles.map((role, position) => ({ ...role, position })));
      }

      // Read back inside the transaction: what was written, nothing later
      const saved = await this.get(tx);
      if (modelView(saved) !== before) {
        await tx
          .update(profile)
          .set({ fitVersion: sql`${profile.fitVersion} + 1` })
          .where(eq(profile.id, 1));
      }
      return saved;
    });
  }
}
