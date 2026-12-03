import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, lt, notExists, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import {
  applications,
  companies,
  jobSnapshots,
  jobs,
  sources,
} from '../db/schema.js';
import { AGGREGATORS } from '../sources/board-link.js';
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
  // How many successful syncs in a row a job may be missing before it is
  // closed: 1 for a company's own board (gone is gone), 3 for an aggregator,
  // whose search results shift from day to day. Default 1.
  closeAfterMisses?: number;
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
  // The external ids of this source's jobs I marked (applied, interested,
  // not interested…): a sync keeps them whatever the fit's rules say
  async markedExternalIds(sourceId: number): Promise<Set<string>> {
    const rows = await this.db
      .select({ externalId: jobs.externalId })
      .from(jobs)
      .innerJoin(applications, eq(applications.jobId, jobs.id))
      .where(eq(jobs.sourceId, sourceId));
    return new Set(rows.map((r) => r.externalId));
  }

  async syncJobs(input: SyncJobsInput): Promise<RunCounts> {
    // One row per external id: a second row for the same key in one upsert
    // would fail the whole batch ("cannot affect row a second time")
    const all = [
      ...new Map(input.jobs.map((job) => [job.externalId, job])).values(),
    ];
    // A job the board lists but marks as expired is closed now, not stored
    // as open: an aggregator's terms ask for it to go at once
    const expired = all.filter(
      (job) => job.expiresAt && job.expiresAt <= input.seenAt,
    );
    const unique = all.filter((job) => !expired.includes(job));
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
              // The row's own values here are the old ones: a new hash
              // means the board changed the posting now
              contentChangedAt: sql`case when ${jobs.contentHash} <> excluded.content_hash then ${input.seenAt}::timestamptz else ${jobs.contentChangedAt} end`,
              lastSeenAt: excluded('last_seen_at'),
              applicants: excluded('applicants'),
              // Seen again, so open again, with no misses counted
              closedAt: null,
              missedSyncs: 0,
            },
          });
      }

      // Expired on the board: closed at once
      const closedExpired = expired.length
        ? await tx
            .update(jobs)
            .set({ closedAt: input.seenAt })
            .where(
              and(
                eq(jobs.sourceId, input.sourceId),
                isNull(jobs.closedAt),
                inArray(
                  jobs.externalId,
                  expired.map((j) => j.externalId),
                ),
              ),
            )
            .returning({ id: jobs.id })
        : [];

      // Open jobs this run didn't see: one more miss each, and closed once
      // they reach the source's limit (one, for a company board). With a
      // limit of 3 the job must also have been missing for 2 days: three
      // quick syncs in a row (the radar, then Sync now twice) mean three
      // days only when they are a day apart.
      const limit = input.closeAfterMisses ?? 1;
      const missingLongEnough = sql`${jobs.lastSeenAt} <= ${input.seenAt}::timestamptz - make_interval(days => ${limit - 1})`;
      const missed = await tx
        .update(jobs)
        .set({
          missedSyncs: sql`${jobs.missedSyncs} + 1`,
          closedAt: sql`case when ${jobs.missedSyncs} + 1 >= ${limit} and ${missingLongEnough} then ${input.seenAt}::timestamptz end`,
        })
        .where(
          and(
            eq(jobs.sourceId, input.sourceId),
            isNull(jobs.closedAt),
            lt(jobs.lastSeenAt, input.seenAt),
          ),
        )
        .returning({ closedAt: jobs.closedAt });
      counts.closed =
        closedExpired.length + missed.filter((j) => j.closedAt).length;
      return counts;
    });
  }

  // One job, one card: links every aggregator copy to its original and moves
  // my status and note onto it. Run after every sync, of any source, since
  // either side can appear first. The original is, in order:
  // - a job from a company's own board, with the same apply link, or the
  //   same company (nameKey) and title (titleKey);
  // - failing that, the oldest other aggregator copy with the same apply
  //   link (two searches finding one job). Not by title: one company often
  //   posts the same title twice (another country, another team), and an
  //   aggregator lists both.
  // A copy whose original is gone (deleted with its source) is shown again.
  // Returns how many links changed.
  async linkDuplicates(): Promise<number> {
    const aggregators = sql.join(
      AGGREGATORS.map((p) => sql`${p}`),
      sql`, `,
    );
    return this.db.transaction(async (tx) => {
      const linked = await tx.execute(sql`
        with copies as (
          select a.id, a.apply_url, a.title_key, ac.name_key
          from ${jobs} a
          join ${sources} s on s.id = a.source_id
          join ${companies} ac on ac.id = a.company_id
          where s.provider in (${aggregators})
        ),
        -- Two equality joins, each served by an index, rather than one join
        -- on "link OR (company AND title)", which no index can serve
        candidates as (
          select cp.id as copy_id, o.id as original_id, true as same_link
          from copies cp
          join ${jobs} o on o.apply_url = cp.apply_url and o.id <> cp.id
          union all
          select cp.id, o.id, false
          from copies cp
          join ${jobs} o on o.title_key = cp.title_key and o.id <> cp.id
          join ${companies} oc on oc.id = o.company_id and oc.name_key = cp.name_key
        ),
        best as (
          select distinct on (c.copy_id) c.copy_id, c.original_id
          from candidates c
          join ${jobs} o on o.id = c.original_id
          join ${sources} os on os.id = o.source_id
          where os.provider not in (${aggregators})
            or (c.same_link and o.id < c.copy_id)
          -- A company's own board first, then an apply-link match, then the oldest
          order by c.copy_id, (os.provider in (${aggregators})), not c.same_link, c.original_id
        )
        update ${jobs} j
        set duplicate_of_id = best.original_id
        from copies cp
        left join best on best.copy_id = cp.id
        where j.id = cp.id
          and j.duplicate_of_id is distinct from best.original_id
      `);

      // The prototype's rule: my status and notes move to the original. Not
      // if it has its own already: then the copy keeps them and stays in the
      // feed. One copy per original moves (the latest touched), since an
      // original can hold one application. The version I applied to goes
      // with them: it is what I applied to, whichever card shows it. Its
      // hash becomes the original's current one: the two texts differ by
      // source, which is no change; a later edit of the original then is.
      const moving = sql`
        select distinct on (j.duplicate_of_id) ap.job_id, j.duplicate_of_id
        from ${applications} ap
        join ${jobs} j on j.id = ap.job_id
        where j.duplicate_of_id is not null
          and not exists (
            select 1 from ${applications} o where o.job_id = j.duplicate_of_id
          )
        order by j.duplicate_of_id, ap.updated_at desc
      `;
      await tx.execute(sql`
        with moving as (${moving})
        update ${jobSnapshots} sn
        set job_id = moving.duplicate_of_id,
          content_hash = (
            select o.content_hash from ${jobs} o where o.id = moving.duplicate_of_id
          )
        from moving
        where sn.job_id = moving.job_id
          and not exists (
            select 1 from ${jobSnapshots} o where o.job_id = moving.duplicate_of_id
          )
      `);
      await tx.execute(sql`
        with moving as (${moving})
        update ${applications} ap
        set job_id = moving.duplicate_of_id
        from moving
        where ap.job_id = moving.job_id
      `);
      return linked.rowCount ?? 0;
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
