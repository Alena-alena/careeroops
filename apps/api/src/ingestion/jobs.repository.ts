import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, lt, notExists, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { companies, jobs } from '../db/schema.js';
import { alias } from 'drizzle-orm/pg-core';
import type { NormalizedJob } from './normalize-job.js';

export type RunCounts = {
  new: number;
  updated: number;
  unchanged: number;
  closed: number;
};

export type SyncJobsInput = {
  sourceId: number;
  companyId: number;
  runId: number;
  // One timestamp for the whole run: every job seen in it gets it as
  // last_seen_at, and any open job of the source with an older one is closed
  seenAt: Date;
  // Every open job on the board: a job missing here is closed
  jobs: NormalizedJob[];
};

// 8 columns per row: 500 rows stay far below Postgres' 65,535 parameters
const BATCH = 500;

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// The value the INSERT tried to write for a column, inside ON CONFLICT
const excluded = (column: string) => sql.raw(`excluded.${column}`);

@Injectable()
export class JobsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // Makes the source's jobs match the board's list: inserts new jobs, updates
  // known ones (keyed by source_id + external_id) and closes the ones that
  // are gone, all in one transaction. Running it twice with the same list
  // changes nothing but last_seen_at: that is what makes a sync safe to repeat.
  // Call it only with a list the board really returned: an empty list closes
  // every job of the source.
  async syncJobs(input: SyncJobsInput): Promise<RunCounts> {
    // One row per external id: a second row for the same key in one upsert
    // would fail the whole batch ("cannot affect row a second time")
    const unique = [
      ...new Map(input.jobs.map((job) => [job.externalId, job])).values(),
    ];
    return this.db.transaction(async (tx) => {
      // An aggregator's jobs belong to their employers: each name gets its
      // company row (made on first sight), the rest the source's company
      const employers = await this.companyIds(
        tx,
        unique.map((j) => j.companyName),
      );

      // Jobs I kept when a source of this company was deleted have no source.
      // If the board lists them again, they belong to this source once more:
      // the upsert below then updates them instead of adding duplicates.
      await this.adoptKeptJobs(
        tx,
        input,
        unique.map((j) => j.externalId),
        [input.companyId, ...employers.values()],
      );

      // What we had before: decides new / updated / unchanged. Postgres 17
      // can't return the old row from an upsert, so we read it first.
      const before = new Map(
        (
          await tx
            .select({
              externalId: jobs.externalId,
              contentHash: jobs.contentHash,
              closedAt: jobs.closedAt,
            })
            .from(jobs)
            .where(eq(jobs.sourceId, input.sourceId))
        ).map((row) => [row.externalId, row]),
      );

      const counts: RunCounts = { new: 0, updated: 0, unchanged: 0, closed: 0 };
      for (const job of unique) {
        const old = before.get(job.externalId);
        if (!old) counts.new++;
        // A closed job that is back on the board counts as updated
        else if (old.contentHash !== job.contentHash || old.closedAt)
          counts.updated++;
        else counts.unchanged++;
      }

      for (let i = 0; i < unique.length; i += BATCH) {
        // companyName is not a column: it became companyId
        const rows = unique
          .slice(i, i + BATCH)
          .map(({ companyName, ...job }) => ({
            ...job,
            sourceId: input.sourceId,
            companyId:
              (companyName && employers.get(companyName)) || input.companyId,
            firstSeenAt: input.seenAt,
            firstSeenRunId: input.runId,
            lastSeenAt: input.seenAt,
          }));
        await tx
          .insert(jobs)
          .values(rows)
          .onConflictDoUpdate({
            target: [jobs.sourceId, jobs.externalId],
            // first_seen_* are not in this list, so they keep the values
            // from the first insert
            set: {
              title: excluded('title'),
              descriptionText: excluded('description_text'),
              applyUrl: excluded('apply_url'),
              locationRaw: excluded('location_raw'),
              postedAt: excluded('posted_at'),
              contentHash: excluded('content_hash'),
              lastSeenAt: excluded('last_seen_at'),
              // Seen again, so open again
              closedAt: null,
            },
          });
      }

      // Open jobs this run didn't see: they left the board
      const closed = await tx
        .update(jobs)
        .set({ closedAt: input.seenAt })
        .where(
          and(
            eq(jobs.sourceId, input.sourceId),
            isNull(jobs.closedAt),
            lt(jobs.lastSeenAt, input.seenAt),
          ),
        )
        .returning({ id: jobs.id });
      counts.closed = closed.length;
      return counts;
    });
  }

  // The id of each employer name, inserting the names not seen before. One
  // statement: DO UPDATE (a no-op) instead of DO NOTHING so RETURNING gives
  // the existing rows too.
  private async companyIds(
    tx: Tx,
    names: (string | null)[],
  ): Promise<Map<string, number>> {
    // Sorted: two syncs then lock the rows they share in the same order and
    // can't deadlock each other
    const unique = [...new Set(names.filter((n): n is string => !!n))].sort();
    if (unique.length === 0) return new Map();
    const rows = await tx
      .insert(companies)
      .values(unique.map((name) => ({ name })))
      .onConflictDoUpdate({
        target: companies.name,
        set: { name: excluded('name') },
      })
      .returning({ id: companies.id, name: companies.name });
    return new Map(rows.map((r) => [r.name, r.id]));
  }

  private async adoptKeptJobs(
    tx: Tx,
    input: SyncJobsInput,
    externalIds: string[],
    // The source's company and, for an aggregator, its jobs' employers
    companyIds: number[],
  ): Promise<void> {
    if (externalIds.length === 0) return;
    const sibling = alias(jobs, 'sibling');
    await tx
      .update(jobs)
      .set({ sourceId: input.sourceId })
      .where(
        and(
          isNull(jobs.sourceId),
          inArray(jobs.companyId, companyIds),
          inArray(jobs.externalId, externalIds),
          // Never two rows for one (source_id, external_id)
          notExists(
            tx
              .select({ one: sql`1` })
              .from(sibling)
              .where(
                and(
                  eq(sibling.sourceId, input.sourceId),
                  eq(sibling.externalId, jobs.externalId),
                ),
              ),
          ),
        ),
      );
  }
}
