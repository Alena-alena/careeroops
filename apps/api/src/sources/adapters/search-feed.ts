// What the aggregator adapters share. On every one a source is a saved
// search (its boardId the canonical query, board-link.ts), the employer
// comes with each job, and the job's page on the site is its link: their
// terms ask to name them as the source and send people through it.
import { BoardUnavailableError } from './source-adapter.js';

// A search wider than this is refused rather than read in part: a job past
// the last page read would look gone and be closed (as for Himalayas)
export const MAX_SEARCH_JOBS = 300;

export const pause = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

export function tooWide(site: string, count: number): BoardUnavailableError {
  // Not retryable: the next try gets the same answer
  return new BoardUnavailableError(
    `The ${site} search matches ${count} jobs; the radar reads up to ${MAX_SEARCH_JOBS}. Narrow it and add it again.`,
  );
}

// Where a remote job can be done from, as the location rules read it:
// "Remote · Europe", "Remote · Poland, Germany", "Remote · Worldwide"
export function remoteFrom(where: string | null | undefined): string {
  const place = where?.trim();
  return `Remote · ${place || 'Worldwide'}`;
}

// Keywords as a filter of our own, for a site whose feed has no search:
// every word must appear in the text, case aside ("react senior")
export function hasWords(text: string, words: string | null): boolean {
  if (!words) return true;
  const haystack = text.toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => haystack.includes(w));
}
