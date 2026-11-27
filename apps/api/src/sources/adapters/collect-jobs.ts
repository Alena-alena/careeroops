import type { Logger } from '@nestjs/common';
import type { z } from 'zod';
import { BoardUnavailableError, type AdapterJob } from './source-adapter.js';

// What every adapter does with a board's raw job list:
// - each job is checked on its own, so one odd job is skipped instead of
//   failing the whole board;
// - a job listed twice reaches ingestion once (keyed by externalId), since
//   one upsert can't hit the same row twice;
// - if jobs came back but none could be read, the board's format changed:
//   that throws, because an empty list would make the sync close every job.
export function collectJobs<T>(
  raw: unknown[],
  schema: z.ZodType<T>,
  toJob: (job: T) => AdapterJob | null,
  board: string,
  logger: Logger,
): AdapterJob[] {
  const jobs = new Map<string, AdapterJob>();
  let skipped = 0;
  for (const item of raw) {
    const parsed = schema.safeParse(item);
    // toJob may drop a job on purpose (Ashby's unlisted ones): not a skip
    if (!parsed.success) {
      skipped++;
      continue;
    }
    const job = toJob(parsed.data);
    if (job && !jobs.has(job.externalId)) jobs.set(job.externalId, job);
  }

  if (raw.length > 0 && skipped === raw.length) {
    throw new BoardUnavailableError(
      `${board}: none of ${raw.length} jobs has the expected shape`,
    );
  }
  if (skipped > 0)
    logger.warn(`${board}: skipped ${skipped} jobs of unexpected shape`);
  return [...jobs.values()];
}

// A date a board sends (ISO text or milliseconds), or null when it is
// missing or not a date
export function toDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Lever and Ashby send the work mode apart from the place ("Europe" +
// Remote). The location text is what later rules read, so the mode joins it
// unless the text already says so: "Europe (Remote)". On-site adds nothing.
export function withWorkMode(
  location: string | null,
  mode: string | null | undefined,
): string | null {
  const label = /^remote$/i.test(mode ?? '')
    ? 'Remote'
    : /^hybrid$/i.test(mode ?? '')
      ? 'Hybrid'
      : null;
  if (!label) return location;
  if (!location) return label;
  return new RegExp(label, 'i').test(location)
    ? location
    : `${location} (${label})`;
}
