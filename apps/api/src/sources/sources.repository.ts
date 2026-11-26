import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { sources } from '../db/schema.js';
import type { BoardLink } from './board-link.js';

// The only place that writes SQL for sources: the service stays testable
// with a plain mock, and queries are in one file
@Injectable()
export class SourcesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async findIdByBoard({
    provider,
    boardId,
  }: BoardLink): Promise<number | null> {
    const [row] = await this.db
      .select({ id: sources.id })
      .from(sources)
      .where(and(eq(sources.provider, provider), eq(sources.boardId, boardId)))
      .limit(1);
    return row?.id ?? null;
  }
}
