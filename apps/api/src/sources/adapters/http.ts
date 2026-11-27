import { decodeHTML } from 'entities';
import type { z } from 'zod';
import { BoardUnavailableError } from './source-adapter.js';

// GET a board API URL with a timeout and check the answer's shape.
// 404 is a normal answer (null); anything unusable is BoardUnavailableError.
export async function getJson<T>(
  url: string,
  schema: z.ZodType<T>,
  timeoutMs: number,
): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    // Network error or timeout: worth another try
    throw new BoardUnavailableError(
      `${url} did not answer: ${String(err)}`,
      true,
    );
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    // Rate limited or a server error: temporary. Any other status (401,
    // 403…) won't change by asking again.
    throw new BoardUnavailableError(
      `${url} answered ${res.status}`,
      res.status === 429 || res.status >= 500,
    );
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    // The timeout also cancels reading a large body, which lands here too
    const timedOut = err instanceof DOMException && err.name === 'TimeoutError';
    throw new BoardUnavailableError(
      `Answer from ${url} ${timedOut ? 'did not finish in time' : 'is not JSON'}`,
      timedOut,
    );
  }

  // JSON of another shape: the API changed
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new BoardUnavailableError(`Unexpected answer from ${url}`);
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
