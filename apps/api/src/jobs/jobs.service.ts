import { Injectable, NotFoundException } from '@nestjs/common';
import {
  decodeCursor,
  encodeCursor,
  type FeedFilters,
  type FeedQuery,
} from './feed.js';
import {
  FeedRepository,
  type ApplicationView,
  type Facets,
  type JobDetail,
  type JobListItem,
} from './feed.repository.js';

// Postgres error code for a foreign key violation
const FOREIGN_KEY_VIOLATION = '23503';

@Injectable()
export class JobsService {
  constructor(private readonly jobs: FeedRepository) {}

  // A page of the feed and the cursor of the next one (null on the last)
  async feed({
    cursor,
    limit,
    ...filters
  }: FeedQuery): Promise<{ items: JobListItem[]; nextCursor: string | null }> {
    // One row more than asked: if it comes back, there is a next page
    const rows = await this.jobs.feed(
      filters,
      cursor ? decodeCursor(cursor) : undefined,
      limit + 1,
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      // cursorAt only feeds the cursor; it is not part of a card
      items: page.map((row) => {
        const item: JobListItem & { cursorAt?: string } = { ...row };
        delete item.cursorAt;
        return item;
      }),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ at: last.cursorAt, id: last.id })
          : null,
    };
  }

  facets(filters: FeedFilters): Promise<Facets> {
    return this.jobs.facets(filters);
  }

  async get(id: number): Promise<JobDetail> {
    const job = await this.jobs.findById(id);
    if (!job) throw notFound(id);
    return job;
  }

  async saveApplication(
    id: number,
    input: { status: ApplicationView['status']; note: string | null },
  ): Promise<{ application: ApplicationView | null }> {
    if (!(await this.jobs.exists(id))) throw notFound(id);
    try {
      return { application: await this.jobs.saveApplication(id, input) };
    } catch (err) {
      // Deleted with its source between the check and the insert
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === FOREIGN_KEY_VIOLATION) throw notFound(id);
      throw err;
    }
  }
}

const notFound = (id: number) => new NotFoundException(`Job ${id} not found`);
