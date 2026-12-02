import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ResilienceService, type ResiliencePolicy } from '@nestjs/resilience';
import { ExtractionService } from '../ai/extraction.service.js';
import { MatchingService } from '../matching/matching.service.js';
import { AdapterRegistry } from '../sources/adapters/adapter-registry.js';
import { AGGREGATORS } from '../sources/board-link.js';
import { JOB_BOARD_POLICY } from '../sources/adapters/job-board-policy.js';
import { BoardUnavailableError } from '../sources/adapters/source-adapter.js';
import { SourcesRepository } from '../sources/sources.repository.js';
import { JobsRepository } from './jobs.repository.js';
import { normalizeJob } from './normalize-job.js';
import {
  RunsRepository,
  SyncInProgressError,
  type RunView,
} from './runs.repository.js';

@Injectable()
export class SyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SyncService.name);
  // Retries a board that failed for a reason a later try can fix
  private readonly boardPolicy: ResiliencePolicy;

  constructor(
    private readonly sources: SourcesRepository,
    private readonly adapters: AdapterRegistry,
    private readonly jobs: JobsRepository,
    private readonly runs: RunsRepository,
    private readonly matching: MatchingService,
    private readonly extraction: ExtractionService,
    resilience: ResilienceService,
  ) {
    this.boardPolicy = resilience.preset(JOB_BOARD_POLICY);
  }

  // A run still marked running at startup belongs to a process that died
  async onApplicationBootstrap(): Promise<void> {
    const count = await this.runs.failInterrupted();
    if (count > 0) this.logger.warn(`Marked ${count} interrupted runs failed`);
  }

  // Reads the board and makes the source's jobs match it. Every attempt is
  // a row in ingest_runs, failed ones included. `retry`: the radar retries a
  // board that failed for a passing reason; "Sync now" doesn't, so the person
  // waiting gets the answer after one timeout, not three.
  async syncSource(
    sourceId: number,
    { retry = false }: { retry?: boolean } = {},
  ): Promise<RunView> {
    const source = await this.sources.findById(sourceId);
    if (!source) throw new NotFoundException(`Source ${sourceId} not found`);
    if (source.paused) {
      throw new ConflictException('This source is paused: resume it to sync');
    }
    const adapter = this.adapters.get(source.provider);
    if (!adapter) {
      throw new UnprocessableEntityException(
        `Syncing ${source.provider} boards is not supported yet`,
      );
    }

    let run: RunView;
    try {
      run = await this.runs.start(sourceId);
    } catch (err) {
      if (err instanceof SyncInProgressError) {
        throw new ConflictException('A sync of this source is already running');
      }
      throw err;
    }

    try {
      // Reading a board is safe to repeat; the run stays open meanwhile
      const fetchJobs = () => adapter.fetchJobs(source.boardId);
      const list = retry
        ? await this.boardPolicy.execute(fetchJobs, {
            source: 'SyncService.syncSource',
          })
        : await fetchJobs();
      // No board: closing every job because of it would be wrong, so the run
      // fails and the jobs stay as they are
      if (!list) {
        await this.runs.fail(run.id, 'The board no longer exists');
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: 'Unprocessable Entity',
          message:
            'The board no longer exists: check the link or delete the source',
          runId: run.id,
        });
      }

      // Only my jobs are stored: none of my roles or outside my countries
      // by the title and location line is dropped here (decision 013). A
      // job I marked is kept whatever the rules say: dropping it would
      // close it while it is still open
      const [relevant, marked] = await Promise.all([
        this.matching.relevance(),
        this.jobs.markedExternalIds(sourceId),
      ]);
      const all = list.map(normalizeJob);
      const kept = all.filter(
        (job) => marked.has(job.externalId) || relevant(job),
      );
      if (kept.length < all.length) {
        this.logger.log(
          `Source ${sourceId}: ${all.length - kept.length} of ${all.length} jobs are none of mine, not stored`,
        );
      }
      const counts = await this.jobs.syncJobs({
        sourceId,
        companyId: source.company.id,
        runId: run.id,
        seenAt: run.startedAt,
        jobs: kept,
        // An aggregator's search shifts from day to day: a job it skipped
        // once is not gone yet
        closeAfterMisses: AGGREGATORS.includes(source.provider) ? 3 : 1,
      });
      const done = await this.runs.succeed(run.id, counts);
      // The source was deleted while this sync ran: its runs went with it
      if (!done) {
        throw new ConflictException('The source was deleted during the sync');
      }
      // One job, one card. The sync itself is done and recorded: a failure
      // here is logged, and the next sync of any source links them again.
      await this.jobs
        .linkDuplicates()
        .catch((err: Error) =>
          this.logger.warn(`Linking duplicates failed: ${err.message}`),
        );
      // New and changed jobs get their fit; never fails the sync
      await this.matching.refresh();
      // Then the model reads the new and changed ones that pass the title
      // filter. In the background: model calls take seconds each, and the
      // person waiting on "Sync now" only needs the jobs
      void this.extraction.refresh();
      return done;
    } catch (err) {
      if (
        err instanceof UnprocessableEntityException ||
        err instanceof ConflictException
      )
        throw err;
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Sync of source ${sourceId} failed: ${message}`);
      try {
        await this.runs.fail(run.id, message);
      } catch (recordErr) {
        // Keep the original error: it says why the sync failed. The run stays
        // running until the next startup marks it failed.
        this.logger.error(
          `Could not record the failure of run ${run.id}: ${String(recordErr)}`,
        );
      }
      if (err instanceof BoardUnavailableError) {
        throw new BadGatewayException({
          statusCode: 502,
          error: 'Bad Gateway',
          message: 'The job board did not answer, try again later',
          runId: run.id,
        });
      }
      throw err;
    }
  }
}
