import { decodeHTML } from 'entities';
import { XMLParser } from 'fast-xml-parser';
import type { z } from 'zod';
import { BoardUnavailableError } from './source-adapter.js';

// GET a board API URL with a timeout and check the answer's shape.
// 404 is a normal answer (null); anything unusable is BoardUnavailableError.
export async function getJson<T>(
  url: string,
  schema: z.ZodType<T>,
  timeoutMs: number,
): Promise<T | null> {
  const res = await getBoardUrl(url, timeoutMs);
  if (!res) return null;
  const body = await readAnswer(url, () => res.json(), 'is not JSON');
  return checked(url, schema, body);
}

// A board's HTML page as text (Djinni's search pages): the same 404 and
// error handling, the reading is the adapter's
export async function getText(
  url: string,
  timeoutMs: number,
): Promise<string | null> {
  const res = await getBoardUrl(url, timeoutMs);
  if (!res) return null;
  return readAnswer(url, () => res.text(), 'could not be read');
}

// The same for a board's XML feed (Personio, Teamtailor). `lists` names the
// elements that are always arrays, so a feed with one job reads like a
// feed with many.
export async function getXml<T>(
  url: string,
  schema: z.ZodType<T>,
  timeoutMs: number,
  lists: readonly string[],
): Promise<T | null> {
  const res = await getBoardUrl(url, timeoutMs);
  if (!res) return null;
  const text = await readAnswer(url, () => res.text(), 'could not be read');
  // A feed never declares a DOCTYPE; one that does is an HTML page in
  // place of the feed, or XML defining its own entities, which a parser
  // could be made to expand into gigabytes ("billion laughs"). Refused
  // before parsing either way.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    throw new BoardUnavailableError(
      `The answer from ${siteOf(url)} is not a job feed`,
    );
  }
  let body: unknown;
  try {
    body = new XMLParser({
      ignoreAttributes: true,
      // Values stay text: an id "007" or a title "2025" isn't a number
      parseTagValue: false,
      trimValues: true,
      // &#039; and &amp; in titles; Teamtailor sends its HTML escaped
      htmlEntities: true,
      isArray: (name) => lists.includes(name),
    }).parse(text, true);
  } catch {
    throw new BoardUnavailableError(
      `The answer from ${siteOf(url)} is not valid XML`,
    );
  }
  return checked(url, schema, body);
}

// The site a URL is on, for a message people read: "himalayas.app", not
// the whole query a search sends
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// Retry-After as milliseconds: seconds ("30") or a date; undefined when
// absent or unreadable
export function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

// What an HTTP status means, in words
function statusWords(status: number): string {
  if (status === 429) return 'too many requests, it asked us to wait';
  if (status === 401 || status === 403) return 'it refused access';
  if (status >= 500) return 'an error on its side';
  return 'an unexpected answer';
}

// The response of a board URL: null for 404, a normal answer ("no such
// board"); BoardUnavailableError when it can't be had
async function getBoardUrl(
  url: string,
  timeoutMs: number,
): Promise<Response | null> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    // Network error or timeout: worth another try
    const timedOut = err instanceof DOMException && err.name === 'TimeoutError';
    throw new BoardUnavailableError(
      timedOut
        ? `${siteOf(url)} did not answer in time`
        : `${siteOf(url)} could not be reached`,
      true,
    );
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    // Rate limited or a server error: temporary. Any other status (401,
    // 403…) won't change by asking again.
    throw new BoardUnavailableError(
      `${siteOf(url)} answered ${res.status}: ${statusWords(res.status)}`,
      res.status === 429 || res.status >= 500,
      {
        status: res.status,
        retryAfterMs: retryAfterMs(res.headers.get('retry-after')),
      },
    );
  }
  return res;
}

// Reads the body; the timeout also cancels reading a large one, which is
// worth another try, unlike a body that isn't what it should be
async function readAnswer<T>(
  url: string,
  read: () => Promise<T>,
  unreadable: string,
): Promise<T> {
  try {
    return await read();
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'TimeoutError';
    throw new BoardUnavailableError(
      `The answer from ${siteOf(url)} ${timedOut ? 'did not finish in time' : unreadable}`,
      timedOut,
    );
  }
}

// An answer of another shape: the API changed
function checked<T>(url: string, schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new BoardUnavailableError(
      `${siteOf(url)} answered in a shape the radar doesn't know: its feed may have changed`,
    );
  }
  return parsed.data;
}

// The <title> of a public page, or null if it doesn't answer in time or has
// none. Used for a company's name where a board's API has no field for it
// (Lever, Ashby); never fails a check, since the name is only a nicety.
export async function pageTitle(
  url: string,
  timeoutMs: number,
): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !res.body) return null;
    // The title is near the top: read until it ends, then stop the
    // download instead of fetching a page that lists hundreds of jobs
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let html = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (value) html += value;
      if (done || /<\/title>/i.test(html) || html.length > 200_000) break;
    }
    await reader.cancel().catch(() => undefined);
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
    return title ? decodeHTML(title).trim() || null : null;
  } catch {
    return null;
  }
}
