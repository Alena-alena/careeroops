import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DraftFact, DraftRole, DraftSkill } from '../ai/extraction.js';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { cvFiles, cvSuggestions } from '../db/schema.js';
import type { NewSuggestion, SuggestionKind } from './suggestions.js';

export type SuggestionView = {
  id: number;
  kind: SuggestionKind;
  data: DraftFact | DraftSkill | DraftRole;
  status: 'pending' | 'accepted' | 'rejected';
  // The CV it came from; null once that CV is deleted
  cv: { id: number; filename: string } | null;
  createdAt: Date;
  decidedAt: Date | null;
};

@Injectable()
export class SuggestionsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // The ones not suggested before, in any status: the rest are skipped by
  // the unique (kind, key), so a second CV, or two analyses at once, add
  // each item once. Answers the rows added
  async add(
    cvId: number,
    llmCallId: number,
    items: NewSuggestion[],
  ): Promise<SuggestionView[]> {
    if (!items.length) return [];
    const added = await this.db
      .insert(cvSuggestions)
      .values(
        items.map((item) => ({
          cvId,
          llmCallId,
          kind: item.kind,
          key: item.key,
          data: item.data,
        })),
      )
      .onConflictDoNothing({
        target: [cvSuggestions.kind, cvSuggestions.key],
      })
      .returning({ id: cvSuggestions.id });
    return this.list(
      undefined,
      added.map((r) => r.id),
    );
  }

  async list(
    status?: SuggestionView['status'],
    ids?: number[],
  ): Promise<SuggestionView[]> {
    if (ids && !ids.length) return [];
    const rows = await this.db
      .select({
        id: cvSuggestions.id,
        kind: cvSuggestions.kind,
        data: cvSuggestions.data,
        status: cvSuggestions.status,
        cvId: cvFiles.id,
        cvFilename: cvFiles.filename,
        createdAt: cvSuggestions.createdAt,
        decidedAt: cvSuggestions.decidedAt,
      })
      .from(cvSuggestions)
      .leftJoin(cvFiles, eq(cvFiles.id, cvSuggestions.cvId))
      .where(
        and(
          status ? eq(cvSuggestions.status, status) : undefined,
          ids ? inArray(cvSuggestions.id, ids) : undefined,
        ),
      )
      .orderBy(desc(cvSuggestions.createdAt), cvSuggestions.id);
    return rows.map(({ cvId, cvFilename, ...row }) => ({
      ...row,
      cv:
        cvId !== null && cvFilename !== null
          ? { id: cvId, filename: cvFilename }
          : null,
    }));
  }

  async get(id: number): Promise<SuggestionView | null> {
    const [row] = await this.list(undefined, [id]);
    return row ?? null;
  }

  // Claims a pending suggestion for a decision, so two clicks (or two tabs)
  // can't both apply it. Answers false when it is no longer pending
  async decide(
    id: number,
    status: 'accepted' | 'rejected',
    data?: DraftFact | DraftSkill | DraftRole,
  ): Promise<boolean> {
    const rows = await this.db
      .update(cvSuggestions)
      .set({
        status,
        decidedAt: sql`now()`,
        ...(data ? { data } : {}),
      })
      .where(and(eq(cvSuggestions.id, id), eq(cvSuggestions.status, 'pending')))
      .returning({ id: cvSuggestions.id });
    return rows.length > 0;
  }

  // Removes pending suggestions without a trace: unlike a rejected one, the
  // item may be suggested again by a later read. One by id, or all of a
  // kind; answers how many went. Accepted and rejected rows stay: they are
  // what keeps an item from being suggested twice
  async remove(
    where: { id: number } | { kind: SuggestionKind } | { cvId: number },
  ): Promise<number> {
    const rows = await this.db
      .delete(cvSuggestions)
      .where(
        and(
          eq(cvSuggestions.status, 'pending'),
          'id' in where
            ? eq(cvSuggestions.id, where.id)
            : 'cvId' in where
              ? eq(cvSuggestions.cvId, where.cvId)
              : eq(cvSuggestions.kind, where.kind),
        ),
      )
      .returning({ id: cvSuggestions.id });
    return rows.length;
  }

  // The text of every fact ever suggested, in any status: a new read's
  // fact that rewords one of them is not suggested again
  async factTexts(): Promise<string[]> {
    const rows = await this.db
      .select({ text: sql<string>`${cvSuggestions.data}->>'text'` })
      .from(cvSuggestions)
      .where(eq(cvSuggestions.kind, 'fact'));
    return rows.map((r) => r.text);
  }

  // Back to pending, when applying an accepted one to the profile failed
  async undo(id: number, data: DraftFact | DraftSkill | DraftRole) {
    await this.db
      .update(cvSuggestions)
      .set({ status: 'pending', decidedAt: null, data })
      .where(eq(cvSuggestions.id, id));
  }
}
