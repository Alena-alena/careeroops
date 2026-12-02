import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import type { JobToExtract } from './ai.service.js';

// A job whose reading failed this many times on its current content is
// left alone until the content changes: retrying it every sync would spend
// the budget on it and keep it at the head of the queue. Every failure that
// may come from the posting counts; a refusal before calling, or the service
// being unreachable, can't come from it and isn't logged against it
export const MAX_FAILURES = 2;

@Injectable()
export class ExtractionsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // The jobs worth reading with the model, newest first:
  // - open, and not an aggregator's copy of a job the radar has (one card)
  // - first seen by the radar in the last `maxAgeDays`. It used to be the
  //   posting date, against a big board's first sync reading every old
  //   job; a sync now stores only my jobs (decision 013), and an opening
  //   posted months ago and still open (13122, posted 18 Aug) was never
  //   read, so it had no assessment and no resume
  // - not set aside by a rule of M5: the fit is counted for this content,
  //   the title matches a target role and the location line names no place
  //   that rules me out (no profile yet: nothing is read). The location
  //   rule used to let a job through, as the model reads places better;
  //   but on aggregator searches nine jobs in ten name a city or country
  //   that isn't mine, and reading them all cost more than everything else
  //   (1 Dec 2026: 3,800 readings, $1.21, in a day)
  // - no extraction yet, or one from other content
  // - fewer than MAX_FAILURES failed readings since the content last changed
  async stale(limit: number, maxAgeDays: number): Promise<JobToExtract[]> {
    const { rows } = await this.db.execute<{
      id: number;
      title: string;
      location_raw: string | null;
      description_text: string | null;
      content_hash: string;
    }>(sql`
      select j.id, j.title, j.location_raw, j.description_text, j.content_hash
      from jobs j
      join job_matches m
        on m.job_id = j.id
        and m.content_hash = j.content_hash
        and m.filtered_by is null
      left join job_extractions e on e.job_id = j.id
      where j.closed_at is null
        and j.duplicate_of_id is null
        and j.first_seen_at >= now() - make_interval(days => ${maxAgeDays})
        and (e.job_id is null or e.content_hash <> j.content_hash)
        and (
          select count(*) from llm_calls c
          where c.job_id = j.id
            and c.task = 'extract_job'
            and c.status in ('invalid_response', 'provider_error', 'bad_response', 'timeout')
            and c.created_at >= coalesce(j.content_changed_at, j.first_seen_at)
        ) < ${MAX_FAILURES}
      order by coalesce(j.posted_at, j.first_seen_at) desc, j.id desc
      limit ${limit}
    `);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      locationRaw: r.location_raw,
      descriptionText: r.description_text,
      contentHash: r.content_hash,
    }));
  }

  // One job to read now, on my request, whatever its age or the rules say:
  // open and not a copy. Null when there is no such job
  async one(jobId: number): Promise<JobToExtract | null> {
    const { rows } = await this.db.execute<{
      id: number;
      title: string;
      location_raw: string | null;
      description_text: string | null;
      content_hash: string;
    }>(sql`
      select j.id, j.title, j.location_raw, j.description_text, j.content_hash
      from jobs j
      where j.id = ${jobId} and j.closed_at is null
    `);
    const r = rows[0];
    return r
      ? {
          id: r.id,
          title: r.title,
          locationRaw: r.location_raw,
          descriptionText: r.description_text,
          contentHash: r.content_hash,
        }
      : null;
  }
}
