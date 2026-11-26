import { Injectable } from '@nestjs/common';
import { z } from 'zod';

const API = 'https://boards-api.greenhouse.io/v1/boards';
// A board answers in well under a second; past this it counts as down
const TIMEOUT_MS = 10_000;

// Only the fields we read. An answer of another shape is treated as a failure
// of Greenhouse, not as a crash of ours.
const boardAnswer = z.object({ name: z.string() });
const jobsAnswer = z.object({ jobs: z.array(z.unknown()) });

export type GreenhouseBoard = { name: string; jobCount: number };

// Greenhouse did not give a usable answer: timeout, network error, 5xx or an
// unexpected body. Different from "no such board", which is a normal answer (null).
export class BoardUnavailableError extends Error {}

// A thin client for the public Greenhouse job board API. Task 5 turns this
// into the Greenhouse adapter that also reads the jobs themselves.
@Injectable()
export class GreenhouseClient {
  async getBoard(boardId: string): Promise<GreenhouseBoard | null> {
    const id = encodeURIComponent(boardId);
    // One after the other: a board that doesn't exist is answered by its 404
    // alone, even if the jobs endpoint would have timed out
    const board = await this.get(`${API}/${id}`, boardAnswer);
    if (!board) return null;
    const jobs = await this.get(`${API}/${id}/jobs`, jobsAnswer);
    if (!jobs) return null;
    return { name: board.name, jobCount: jobs.jobs.length };
  }

  private async get<T>(url: string, schema: z.ZodType<T>): Promise<T | null> {
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new BoardUnavailableError(
        `Greenhouse did not answer: ${String(err)}`,
      );
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new BoardUnavailableError(`Greenhouse answered ${res.status}`);
    }

    // An HTML error page or a changed API both end up here
    const parsed = schema.safeParse(await res.json().catch(() => undefined));
    if (!parsed.success) {
      throw new BoardUnavailableError(`Unexpected answer from ${url}`);
    }
    return parsed.data;
  }
}
