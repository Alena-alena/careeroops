import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { parseBoardLink, type Provider } from './board-link.js';
import {
  BoardUnavailableError,
  GreenhouseClient,
} from './greenhouse.client.js';
import { SourcesRepository } from './sources.repository.js';

// Providers that can be synced. Lever and Ashby links are recognised but
// answered as unsupported until their adapters exist (M7).
const SUPPORTED: readonly Provider[] = ['greenhouse'];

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
    private readonly greenhouse: GreenhouseClient,
  ) {}

  // Checks a pasted link without saving anything
  async check(link: string): Promise<CheckResult> {
    const board = parseBoardLink(link);
    if (!board) return { status: 'unsupported', provider: null, boardId: null };
    if (!SUPPORTED.includes(board.provider))
      return { status: 'unsupported', ...board };

    // Before the network call: a board already added needs no request
    const sourceId = await this.repository.findIdByBoard(board);
    if (sourceId !== null) return { status: 'duplicate', ...board, sourceId };

    try {
      const found = await this.greenhouse.getBoard(board.boardId);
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
}
