import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { jobExtractions, jobMatches, jobs } from '../db/schema.js';
import { type JobFacts, MATCHER_VERSION, type Match } from './score.js';

export type StaleJob = {
  id: number;
  title: string;
  locationRaw: string | null;
  descriptionText: string | null;
  contentHash: string;
  // The model's reading of this content, if any
  facts: JobFacts | null;
  // As Postgres wrote it, to the microsecond: a JS Date keeps milliseconds
  // only, and a cut time would never equal the stored one again
  extractedAt: string | null;
};

@Injectable()
export class MatchesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // Jobs whose match is missing or was counted from another profile
  // version, other content, older rules or another model reading, a page
  // at a time in id order. Only a reading of the current content counts.
  async stale(
    version: number,
    afterId: number,
    limit: number,
  ): Promise<StaleJob[]> {
    const rows = await this.db
      .select({
        id: jobs.id,
        title: jobs.title,
        locationRaw: jobs.locationRaw,
        descriptionText: jobs.descriptionText,
        contentHash: jobs.contentHash,
        data: jobExtractions.data,
        extractedAt: sql<string | null>`${jobExtractions.extractedAt}::text`,
      })
      .from(jobs)
      .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
      .leftJoin(
        jobExtractions,
        and(
          eq(jobExtractions.jobId, jobs.id),
          eq(jobExtractions.contentHash, jobs.contentHash),
        ),
      )
      .where(
        and(
          gt(jobs.id, afterId),
          or(
            isNull(jobMatches.jobId),
            ne(jobMatches.profileVersion, version),
            ne(jobMatches.contentHash, jobs.contentHash),
            ne(jobMatches.matcherVersion, MATCHER_VERSION),
            sql`${jobMatches.extractedAt} is distinct from ${jobExtractions.extractedAt}`,
          ),
        ),
      )
      .orderBy(asc(jobs.id))
      .limit(limit);
    return rows.map(({ data, extractedAt, ...job }) => ({
      ...job,
      extractedAt,
      facts: data
        ? {
            allowedCountries: data.allowed_countries,
            allowedRegions: data.allowed_regions,
            workMode: data.work_mode,
            salary: data.salary,
          }
        : null,
    }));
  }

  // A row counted from an older profile never replaces one from a newer:
  // two refreshes can overlap when a save lands during a sync's refresh.
  // A job deleted meanwhile is skipped (the insert reads it back from jobs).
  async save(
    version: number,
    rows: { job: StaleJob; match: Match }[],
  ): Promise<void> {
    if (!rows.length) return;
    await this.db
      .insert(jobMatches)
      .select(
        sql`select v.job_id, v.profile_version, v.content_hash, ${MATCHER_VERSION}::int, v.score, v.location::location_fit, v.work_mode::work_mode, v.skills, v.role, v.filtered_by::match_filter, now(), v.salary, v.below_min, v.extracted_at
            from jsonb_to_recordset(${JSON.stringify(
              rows.map(({ job, match }) => ({
                job_id: job.id,
                profile_version: version,
                content_hash: job.contentHash,
                score: match.score,
                location: match.location,
                work_mode: match.workMode,
                skills: match.skills,
                role: match.role,
                filtered_by: match.filteredBy,
                salary: match.salary,
                below_min: match.belowMin,
                extracted_at: job.extractedAt,
              })),
            )}::jsonb) as v(job_id int, profile_version int, content_hash text, score int, location text, work_mode text, skills jsonb, role text, filtered_by text, salary jsonb, below_min boolean, extracted_at timestamptz)
            join jobs on jobs.id = v.job_id`,
      )
      .onConflictDoUpdate({
        target: jobMatches.jobId,
        set: {
          profileVersion: sql`excluded.profile_version`,
          contentHash: sql`excluded.content_hash`,
          matcherVersion: sql`excluded.matcher_version`,
          score: sql`excluded.score`,
          location: sql`excluded.location`,
          workMode: sql`excluded.work_mode`,
          skills: sql`excluded.skills`,
          role: sql`excluded.role`,
          filteredBy: sql`excluded.filtered_by`,
          computedAt: sql`excluded.computed_at`,
          salary: sql`excluded.salary`,
          belowMin: sql`excluded.below_min`,
          extractedAt: sql`excluded.extracted_at`,
        },
        setWhere: sql`${jobMatches.profileVersion} <= excluded.profile_version`,
      });
  }
}
