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
  // The employer from an aggregator; null on a company's own board, whose
  // jobs all belong to the source's company. Not in the hash: it decides
  // the company row, not whether the posting changed.
  companyName: string | null;
  // Not in the hash either: a passed date closes the job, it is not an edit
  expiresAt: Date | null;
  // Not in the hash: the count moves every day, the posting doesn't
  applicants: number | null;
};

// Plain text that reads like the posting: paragraphs and lists kept,
// links without their URLs, no images, headings not shouted
const TEXT_OPTIONS = {
  wordwrap: false as const,
  selectors: [
    { selector: 'a', options: { ignoreHref: true } },
    { selector: 'img', format: 'skip' },
    // Columns stay apart ("Level   Senior"), not glued into "LevelSenior"
    {
      selector: 'table',
      format: 'dataTable',
      options: { uppercaseHeaderCells: false, colSpacing: 3, rowSpacing: 0 },
    },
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
  return {
    ...normalized,
    contentHash: contentHash(normalized),
    companyName: oneLine(job.companyName ?? '') || null,
    expiresAt: job.expiresAt ?? null,
    applicants: job.applicants ?? null,
  };
}

// No paragraph, line break or list tag, but line breaks in the text: a
// posting written as plain text or Markdown (some Himalayas jobs), perhaps
// in one wrapping <div>. Read as HTML, its line breaks would be spaces and
// "## Job Title" would run into the text before it.
const BLOCK_TAG = /<(p|br|li|ul|ol|h[1-6]|tr|table|pre)\b/i;
const isPlainText = (html: string) =>
  !BLOCK_TAG.test(html) && html.includes('\n');

// Plain text or Markdown as plain text: tags and entities out, line breaks
// kept, Markdown's marks dropped ("## Role" is "Role", "**must**" is "must",
// "* item" is "• item")
function plainText(text: string): string {
  return decodeHTML(text.replace(/<[^>]+>/g, ''))
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^[ \t]*[*-][ \t]+/gm, '• ');
}

// contentHtml is plain HTML: each adapter undoes its board's own encoding
export function htmlToText(html: string): string {
  const text = isPlainText(html)
    ? plainText(html)
    : convert(html, TEXT_OPTIONS);
  return text
    .replace(/\u00a0/g, ' ') // non-breaking spaces from &nbsp;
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
function contentHash(
  job: Omit<
    NormalizedJob,
    'contentHash' | 'companyName' | 'expiresAt' | 'applicants'
  >,
): string {
  const content = [
    job.title,
    job.descriptionText,
    job.locationRaw,
    job.applyUrl,
  ];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}
