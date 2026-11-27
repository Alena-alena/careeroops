import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  ImportBatchesRepository,
  ImportBusyError,
  type ImportBatchView,
  type StoredResult,
} from './import-batches.repository.js';
import { parseBoardLink } from './board-link.js';
import { mapLimit } from './map-limit.js';
import {
  BATCH_CONCURRENCY,
  findRepeats,
  SourcesService,
} from './sources.service.js';

// After each check a worker waits this long before its next board: 5 at a
// time with pauses is ~300 links a minute, polite to the boards
const PAUSE_MS = 200;

// A long list of links (51 to 1000) checked in the background: the same
// check as the short list, line by line, each result saved as it comes, so
// the page can leave and come back. A list cut short by a stopped API
// resumes at the next start, from the lines without a result.
@Injectable()
export class ImportBatchesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ImportBatchesService.name);
  // Tests set 0
  pauseMs = PAUSE_MS;

  constructor(
    private readonly batches: ImportBatchesRepository,
    private readonly sources: SourcesService,
  ) {}

  onApplicationBootstrap(): void {
    void this.batches
      .running()
      .then((running) => {
        for (const batch of running) {
          this.logger.log(`Resuming the check of list ${batch.id}`);
          void this.run(batch.id);
        }
      })
      .catch((err: Error) =>
        this.logger.error('Could not resume the link lists', err),
      );
  }

  // 202 with the list; the check goes on in the background. 409 while
  // another list is being checked.
  async start(links: string[]): Promise<ImportBatchView> {
    let batch: ImportBatchView;
    try {
      batch = await this.batches.create(links);
    } catch (err) {
      if (err instanceof ImportBusyError) {
        throw new ConflictException({
          code: 'import_busy',
          message: 'A list is already being checked: wait for it to finish',
        });
      }
      throw err;
    }
    void this.run(batch.id);
    return batch;
  }

  latest() {
    return this.batches.latest();
  }

  async remove(id: number): Promise<void> {
    if (!(await this.batches.remove(id))) {
      throw new NotFoundException(`No finished list ${id}`);
    }
  }

  // Checks the lines without a result, then marks the list done. A line
  // whose check fails unexpectedly (the database, not the board) is saved as
  // "no answer", so the list always finishes.
  async run(batchId: number): Promise<void> {
    try {
      // Repeats are found over the whole list, also on resume
      const sameAs = findRepeats(await this.batches.links(batchId));
      const pending = await this.batches.pending(batchId);
      await mapLimit(pending, BATCH_CONCURRENCY, async ({ idx, link }) => {
        const first = sameAs[idx];
        let result: StoredResult;
        if (first !== undefined) {
          result = { status: 'repeat', sameAs: first };
        } else {
          try {
            result = await this.sources.inspect(link);
          } catch (err) {
            this.logger.warn(
              `List ${batchId}, line ${idx}: ${(err as Error).message}`,
            );
            // inspect() only gets here with a recognised board link
            const board = parseBoardLink(link);
            result = board
              ? { status: 'unavailable', ...board }
              : { status: 'unsupported', provider: null, boardId: null };
          }
          await pause(this.pauseMs);
        }
        await this.batches.saveResult(batchId, idx, result);
      });
      await this.batches.finish(batchId);
      this.logger.log(`List ${batchId} checked: ${pending.length} lines`);
    } catch (err) {
      // Left running: the next start resumes it from where it stopped.
      // Until then the page shows it stuck and a new list answers 409: a
      // database failure is the only way here, and a restart fixes both.
      this.logger.error(`Checking list ${batchId} stopped`, err as Error);
    }
  }
}

const pause = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
