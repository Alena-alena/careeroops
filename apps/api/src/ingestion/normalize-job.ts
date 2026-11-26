import { createHash } from 'node:crypto';
import { decodeHTML } from 'entities';
import { convert } from 'html-to-text';
import type { AdapterJob } from '../sources/adapters/source-adapter.js';

// A job ready to store: the columns of `jobs` that come from the board
export type NormalizedJob = {
  externalId: string;
  title: string;
  descriptionText: string;
  applyUrl: string;
  locationRaw: string | null;
  postedAt: Date | null;
  contentHash: string;
};

// Plain text that reads like the posting: paragraphs and lists kept,
// links without their URLs, no images, headings not shouted
const TEXT_OPTIONS = {
  wordwrap: false as const,
  selectors: [
    { selector: 'a', options: { ignoreHref: true } },
    { selector: 'img', format: 'skip' },
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((h) => ({
      selector: h,
      options: { uppercase: false },
    })),
  ],
};

// Turns what a board sent into what we store. Pure: no network, no database,
// the same input always gives the same output (and the same hash).
export function normalizeJob(job: AdapterJob): NormalizedJob {
  const normalized = {
    externalId: job.externalId,
    title: oneLine(job.title),
    descriptionText: htmlToText(job.contentHtml),
    applyUrl: job.applyUrl.trim(),
    locationRaw: oneLine(job.locationRaw ?? '') || null,
    postedAt: job.postedAt,
  };
  return { ...normalized, contentHash: contentHash(normalized) };
}

// Greenhouse escapes its HTML once more ("&lt;p&gt;"), so the markup arrives
// as text. Decoding first turns it back into HTML; for a board that sends
// plain HTML this changes nothing a reader would see.
export function htmlToText(html: string): string {
  const text = convert(decodeHTML(html), TEXT_OPTIONS);
  return text
    .replace(/ /g, ' ') // non-breaking spaces from &nbsp;
    .replace(/[ \t]+\n/g, '\n') // trailing spaces on a line
    .replace(/\n{3,}/g, '\n\n') // at most one empty line between blocks
    .trim();
}

// "  Senior   Engineer \n" -> "Senior Engineer"
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// What makes a job "updated" for the sync: the text a reader sees changed.
// postedAt is left out (it is set once), and the field order is fixed by the
// array, so the same content always gives the same hash.
function contentHash(job: Omit<NormalizedJob, 'contentHash'>): string {
  const content = [
    job.title,
    job.descriptionText,
    job.locationRaw,
    job.applyUrl,
  ];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}
