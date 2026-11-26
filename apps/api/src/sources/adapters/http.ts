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

  // An HTML error page or a changed API both end up here
  const parsed = schema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) {
    throw new BoardUnavailableError(`Unexpected answer from ${url}`);
  }
  return parsed.data;
}
