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
import {
  DuplicateSourceError,
  SourcesRepository,
  type SourceView,
} from './sources.repository.js';

export type CheckResult =
  | {
      status: 'found';
      provider: Provider;
      boardId: string;
      companyName: string;
      jobCount: number;
    }
  | {
      status: 'duplicate';
      provider: Provider;
      boardId: string;
      sourceId: number;
    }
  | { status: 'not_found'; provider: Provider; boardId: string }
  | {
      status: 'unsupported';
      provider: Provider | null;
      boardId: string | null;
    };

@Injectable()
export class SourcesService {
  private readonly logger = new Logger(SourcesService.name);

  constructor(
    private readonly repository: SourcesRepository,
    private readonly adapters: AdapterRegistry,
  ) {}

  // Checks a pasted link without saving anything
  async check(link: string): Promise<CheckResult> {
    const board = parseBoardLink(link);
    if (!board) return { status: 'unsupported', provider: null, boardId: null };
    // Lever and Ashby links are recognised, but without an adapter (M7)
    // they are unsupported
    const adapter = this.adapters.get(board.provider);
    if (!adapter) return { status: 'unsupported', ...board };

    // Before the network call: a board already added needs no request
    const sourceId = await this.repository.findIdByBoard(board);
    if (sourceId !== null) return { status: 'duplicate', ...board, sourceId };

    try {
      const found = await adapter.getBoard(board.boardId);
      if (!found) return { status: 'not_found', ...board };
      return {
        status: 'found',
        ...board,
        companyName: found.name,
        jobCount: found.jobCount,
      };
    } catch (err) {
      // Not the user's mistake and not an answer about the board: 502
      if (err instanceof BoardUnavailableError) {
        // The reason (timeout, status, shape) is only in the log, not the answer
        this.logger.warn(`Check of ${board.boardId} failed: ${err.message}`);
        throw new BadGatewayException(
          'The job board did not answer, try again',
        );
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
