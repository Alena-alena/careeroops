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
    throw new BoardUnavailableError(`${url} did not answer: ${String(err)}`);
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new BoardUnavailableError(`${url} answered ${res.status}`);
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    // The timeout also cancels reading a large body, which lands here too
    const reason =
      err instanceof DOMException && err.name === 'TimeoutError'
        ? 'did not finish in time'
        : 'is not JSON';
    throw new BoardUnavailableError(`Answer from ${url} ${reason}`);
  }

  // JSON of another shape: the API changed
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new BoardUnavailableError(`Unexpected answer from ${url}`);
  }
  return parsed.data;
}
