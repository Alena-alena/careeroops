import type { Provider } from '../board-link.js';

// What the check shows before a source is added
export type BoardInfo = { name: string; jobCount: number };

// One job as the board gives it, in the same shape for every provider.
// Cleaning it up (HTML to text, trimming, the content hash) is task 6.
export type AdapterJob = {
  // The job's ID on the board, as text: Greenhouse uses numbers, others UUIDs
  externalId: string;
  title: string;
  applyUrl: string;
  locationRaw: string | null;
  postedAt: Date | null;
  // Plain HTML: an adapter decodes whatever extra escaping its board adds
  contentHtml: string;
  // The employer, from an aggregator, whose jobs come from many companies.
  // A company's own board leaves it out: its jobs are the source's company.
  companyName?: string;
  // When the board says the job expires. Past that, the sync closes it at
  // once, whatever rule it follows for jobs that go missing.
  expiresAt?: Date;
  // How many people have applied, where the board says (Djinni): how
  // crowded the job is. Not part of the posting: a change is no edit.
  applicants?: number;
};

// The board did not give a usable answer: timeout, network error, 5xx or an
// unexpected body. Different from "no such board", which is a normal answer.
// `retryable`: a later try may well work (a timeout, 429, a 5xx); an answer
// of the wrong shape or a 403 will come back the same, so it is not retried.
export class BoardUnavailableError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
    // The HTTP answer, when there was one: its status, and for 429 the
    // wait its Retry-After header asked for (none: it didn't say)
    readonly http?: { status: number; retryAfterMs?: number },
  ) {
    super(message);
  }
}

// Everything the rest of the app knows about a job board. Ingestion, the
// check and the feed work with these types only: each board system
// (Greenhouse, Lever, Ashby, Himalayas, Personio, Teamtailor, Workable) is a
// class that implements this interface, and nothing else knows them.
export interface SourceAdapter {
  readonly provider: Provider;
  // null when the board does not exist
  getBoard(boardId: string): Promise<BoardInfo | null>;
  // Every open job on the board; null when the board does not exist
  fetchJobs(boardId: string): Promise<AdapterJob[] | null>;
}
