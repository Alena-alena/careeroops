import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { applications, cvFiles, cvSuggestions } from '../db/schema.js';

export type CvView = {
  id: number;
  filename: string;
  size: number;
  uploadedAt: Date;
  // Jobs marked Applied or Interview with this CV; a mark cleared back to
  // a note alone keeps its cv_id but isn't counted
  sentWith: number;
};

@Injectable()
export class CvsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // Newest first
  async list(): Promise<CvView[]> {
    return this.db
      .select({
        id: cvFiles.id,
        filename: cvFiles.filename,
        size: cvFiles.size,
        uploadedAt: cvFiles.uploadedAt,
        sentWith: count(applications.jobId),
      })
      .from(cvFiles)
      .leftJoin(
        applications,
        and(
          eq(applications.cvId, cvFiles.id),
          inArray(applications.status, ['applied', 'interview']),
        ),
      )
      .groupBy(cvFiles.id)
      .orderBy(desc(cvFiles.uploadedAt), desc(cvFiles.id));
  }

  async get(id: number) {
    const [row] = await this.db
      .select()
      .from(cvFiles)
      .where(eq(cvFiles.id, id));
    return row ?? null;
  }

  async findBySha256(sha256: string) {
    const [row] = await this.db
      .select({ id: cvFiles.id, filename: cvFiles.filename })
      .from(cvFiles)
      .where(eq(cvFiles.sha256, sha256));
    return row ?? null;
  }

  async insert(values: typeof cvFiles.$inferInsert): Promise<CvView> {
    const [row] = await this.db.insert(cvFiles).values(values).returning({
      id: cvFiles.id,
      filename: cvFiles.filename,
      size: cvFiles.size,
      uploadedAt: cvFiles.uploadedAt,
    });
    return { ...row, sentWith: 0 };
  }

  // The removed row's storage key, or null if there was none. Applications
  // sent with it keep their mark; their cv_id empties (ON DELETE SET NULL).
  // What its reads left pending goes with it: a suggestion from a CV I
  // deleted is nothing I still mean to review. Accepted and rejected ones
  // stay (their cv_id goes null): they keep an item from coming back
  async delete(id: number): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      await tx
        .delete(cvSuggestions)
        .where(
          and(eq(cvSuggestions.cvId, id), eq(cvSuggestions.status, 'pending')),
        );
      const [row] = await tx
        .delete(cvFiles)
        .where(eq(cvFiles.id, id))
        .returning({ storageKey: cvFiles.storageKey });
      return row?.storageKey ?? null;
    });
  }
}
