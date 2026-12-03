import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { parseBoardLink, type Provider } from './board-link.js';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import { BoardUnavailableError } from './adapters/source-adapter.js';
import { knownAggregatorOf } from './aggregator-catalog.js';
import { AggregatorWishesRepository } from './aggregator-wishes.repository.js';
import { BoardFinder, boardUrl } from './board-finder.js';
import { mapLimit } from './map-limit.js';
import { isMiss, MissesRepository } from './misses.repository.js';
import {
  DuplicateSourceError,
  SourcesRepository,
  type SourceView,
} from './sources.repository.js';

// A line that was a name or a site, not a board link: how its board was
// found, and the board's own link (what the form adds)
type Found = { foundBy?: 'name' | 'page'; boardUrl?: string };

export type CheckResult =
  | ({
      status: 'found';
      provider: Provider;
      boardId: string;
      companyName: string;
      jobCount: number;
    } & Found)
  | ({
      status: 'duplicate';
      provider: Provider;
      boardId: string;
      sourceId: number;
    } & Found)
  | { status: 'not_found'; provider: Provider; boardId: string }
  // A link to a known aggregator with no adapter yet: it went on my
  // wishlist (aggregator-catalog.ts), as the prototype says
  // A job site: on the wishlist, or (supported) read through a search
  | {
      status: 'aggregator';
      name: string;
      supported?: boolean;
      // Read once and dropped: why it isn't added
      retired?: string;
    }
  | {
      status: 'unsupported';
      provider: Provider | null;
      boardId: string | null;
    };

export type InspectResult =
  CheckResult | { status: 'unavailable'; provider: Provider; boardId: string };

// One line of a checked list: the link as sent, plus its result
export type BatchItem = { link: string } & (
  | InspectResult
  // Names the same board as line `sameAs` (0-based), checked there
  | { status: 'repeat'; sameAs: number }
);

// Requests to job boards at once during a list check: fast enough for 50
// links (about 10 s), gentle enough not to look like a flood to the boards
export const BATCH_CONCURRENCY = 5;

// The board alone, without how it was found
const pick = ({
  provider,
  boardId,
}: {
  provider: Provider;
  boardId: string;
}) => ({
  provider,
  boardId,
});

// For each line, the earlier line that names the same board (checked there
// once), or undefined. A line that is no board link repeats an identical one.
export function findRepeats(links: string[]): (number | undefined)[] {
  const firstLine = new Map<string, number>();
  return links.map((link, i) => {
    const board = parseBoardLink(link);
    const key = board
      ? `${board.provider}:${board.boardId}`
      : link.trim().toLowerCase();
    const first = firstLine.get(key);
    if (first === undefined) firstLine.set(key, i);
    return first;
  });
}

@Injectable()
export class SourcesService {
  private readonly logger = new Logger(SourcesService.name);

  constructor(
    private readonly repository: SourcesRepository,
    private readonly adapters: AdapterRegistry,
    private readonly finder: BoardFinder,
    private readonly wishes: AggregatorWishesRepository,
    private readonly misses: MissesRepository,
  ) {}

  // Checks a pasted link without saving anything
  async check(link: string): Promise<CheckResult> {
    const result = await this.inspect(link);
    // One link: a board that did not answer fails the request, so the form
    // says "try again" (not the user's mistake and not an answer: 502)
    if (result.status === 'unavailable') {
      throw new BadGatewayException('The job board did not answer, try again');
    }
    return result;
  }

  // Checks a pasted list, one result per line in the same order. Each line
  // gets exactly the single check's answer, except two cases: a board that
  // did not answer is `unavailable` on its line (the rest of the list is not
  // lost to one 502), and a line naming a board an earlier line already
  // named is `repeat`, checked once.
  async checkBatch(links: string[]): Promise<BatchItem[]> {
    const sameAs = findRepeats(links);
    return mapLimit(links, BATCH_CONCURRENCY, async (link, i) => {
      const first = sameAs[i];
      if (first !== undefined) return { link, status: 'repeat', sameAs: first };
      return { link, ...(await this.inspect(link)) };
    });
  }

  // The check itself; a board that did not answer is a result, not an error.
  // Public for the background list check (ImportBatchesService). A line it
  // couldn't add is remembered in source_misses (the Sources page lists
  // them); one whose board it finds is no longer a miss.
  async inspect(link: string): Promise<InspectResult> {
    const result = await this.inspectBoard(link);
    if (isMiss(result)) await this.misses.record(link, result);
    else await this.misses.clear(link);
    return result;
  }

  private async inspectBoard(link: string): Promise<InspectResult> {
    const parsed = parseBoardLink(link);
    // A job site's page, not a search: one the radar reads is added as a
    // search instead; one it can't read yet goes onto the wishlist
    const aggregator = parsed ? null : knownAggregatorOf(link);
    // Dropped: not added, with the reason
    if (aggregator?.retired) {
      return {
        status: 'aggregator',
        name: aggregator.name,
        retired: aggregator.retired,
      };
    }
    if (aggregator?.supported) {
      return { status: 'aggregator', name: aggregator.name, supported: true };
    }
    if (aggregator) {
      await this.wishes.add('known', aggregator.name);
      return { status: 'aggregator', name: aggregator.name };
    }
    // Not a board link: a company's name or site, whose board is looked for
    const discovered = parsed ? null : await this.finder.find(link);
    const board = parsed ?? discovered;
    if (!board) return { status: 'unsupported', provider: null, boardId: null };
    const found: Found = discovered
      ? { foundBy: discovered.foundBy, boardUrl: boardUrl(discovered) }
      : {};
    // A recognised link of a system with no adapter yet is unsupported
    // they are unsupported
    const adapter = this.adapters.get(board.provider);
    if (!adapter) return { status: 'unsupported', ...pick(board) };

    // Before the network call: a board already added needs no request
    const sourceId = await this.repository.findIdByBoard(board);
    if (sourceId !== null) {
      return { status: 'duplicate', ...pick(board), sourceId, ...found };
    }

    try {
      const info = await adapter.getBoard(board.boardId);
      if (!info) return { status: 'not_found', ...pick(board) };
      return {
        status: 'found',
        ...pick(board),
        companyName: info.name,
        jobCount: info.jobCount,
        ...found,
      };
    } catch (err) {
      if (err instanceof BoardUnavailableError) {
        // The reason (timeout, status, shape) is only in the log, not the answer
        this.logger.warn(`Check of ${board.boardId} failed: ${err.message}`);
        return { status: 'unavailable', ...pick(board) };
      }
      throw err;
    }
  }

  list(): Promise<SourceView[]> {
    return this.repository.list();
  }

  // Adds a source only for a link the check answers "found": the same rules
  // as the check, so the form can't save what the check would reject
  async add(link: string): Promise<SourceView> {
    const result = await this.check(link);
    switch (result.status) {
      case 'found':
        break;
      case 'duplicate':
        throw duplicate(result.sourceId);
      case 'not_found':
        throw new UnprocessableEntityException('No job board at this link');
      case 'aggregator':
        throw new UnprocessableEntityException(
          result.retired
            ? `${result.name} is not read any more: ${result.retired}`
            : `${result.name} is an aggregator CareerOops can't read yet; it is on your wishlist`,
        );
      case 'unsupported':
        throw new UnprocessableEntityException(
          'This link is not a supported job board',
        );
    }

    const board = { provider: result.provider, boardId: result.boardId };
    let id: number;
    try {
      id = await this.repository.create(board, result.companyName);
    } catch (err) {
      // Added by another request between the check and the insert: answer
      // exactly as the check would have, with the id that request created
      if (err instanceof DuplicateSourceError) {
        throw duplicate(await this.repository.findIdByBoard(board));
      }
      throw err;
    }
    return this.get(id);
  }

  async get(id: number): Promise<SourceView> {
    const source = await this.repository.findById(id);
    if (!source) throw new NotFoundException(`Source ${id} not found`);
    return source;
  }

  async setPaused(id: number, paused: boolean): Promise<SourceView> {
    if (!(await this.repository.setPaused(id, paused))) {
      throw new NotFoundException(`Source ${id} not found`);
    }
    return this.get(id);
  }

  // Returns how many jobs went with the source and how many I kept
  async remove(id: number): Promise<{ deletedJobs: number; keptJobs: number }> {
    const result = await this.repository.delete(id);
    if (!result) throw new NotFoundException(`Source ${id} not found`);
    return result;
  }
}

// Same shape as Nest's other errors, plus the id of the existing source
function duplicate(sourceId: number | null): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: 'This board is already a source',
    sourceId,
  });
}
