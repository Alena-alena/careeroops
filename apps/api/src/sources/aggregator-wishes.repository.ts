import { Inject, Injectable } from '@nestjs/common';
import { asc } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { aggregatorWishes } from '../db/schema.js';

export type AggregatorWish = typeof aggregatorWishes.$inferSelect;

@Injectable()
export class AggregatorWishesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async list(): Promise<AggregatorWish[]> {
    return this.db
      .select()
      .from(aggregatorWishes)
      .orderBy(asc(aggregatorWishes.createdAt), asc(aggregatorWishes.id));
  }

  // Once per name, in any case: wishing twice is not an error, the first
  // wish (and its reason) stays
  async add(
    kind: AggregatorWish['kind'],
    name: string,
    why: string | null = null,
  ): Promise<void> {
    await this.db
      .insert(aggregatorWishes)
      .values({ kind, name, why })
      .onConflictDoNothing();
  }
}
