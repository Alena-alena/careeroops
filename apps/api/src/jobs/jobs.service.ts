import { FitService, type FitView } from '../ai/fit.service.js';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  decodeCursor,
  encodeCursor,
  type FeedFilters,
  type FeedQuery,
} from './feed.js';
import {
  FeedRepository,
  type ApplicationView,
  type Facets,
  type JobDetail,
  type JobListItem,
} from './feed.repository.js';

// Postgres error code for a foreign key violation
const FOREIGN_KEY_VIOLATION = '23503';
const CV_FOREIGN_KEY = 'applications_cv_id_cv_files_id_fk';
const RESUME_FOREIGN_KEY = 'applications_resume_id_resumes_id_fk';

@Injectable()
export class JobsService {
  constructor(
    private readonly jobs: FeedRepository,
    private readonly fit: FitService,
  ) {}

  // A page of the feed and the cursor of the next one (null on the last)
  async feed({
    cursor,
    limit,
    sort,
    ...filters
  }: FeedQuery): Promise<{ items: JobListItem[]; nextCursor: string | null }> {
    // One row more than asked: if it comes back, there is a next page
    const rows = await this.jobs.feed(
      filters,
      cursor ? decodeCursor(cursor, sort) : undefined,
      limit + 1,
      sort,
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      // cursorAt and fitKey only feed the cursor; they are not part of a card
      items: page.map(({ cursorAt: _at, fitKey: _fit, ...item }) => item),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({
              at: last.cursorAt,
              id: last.id,
              ...(sort === 'fit' && { fit: last.fitKey }),
            })
          : null,
    };
  }

  facets(filters: FeedFilters): Promise<Facets> {
    return this.jobs.facets(filters);
  }

  // The card's fields, the page's own, and where the AI assessment stands:
  // `fit` is the card's summary of it, `assessment` the whole of it
  async get(id: number): Promise<JobDetail & { assessment: FitView }> {
    const job = await this.jobs.findById(id);
    if (!job) throw notFound(id);
    return { ...job, assessment: await this.fit.view(id) };
  }

  async saveApplication(
    id: number,
    input: {
      status: ApplicationView['status'];
      note: string | null;
      cvId?: number | null;
      resumeId?: number | null;
    },
  ): Promise<{ application: ApplicationView | null }> {
    if (!(await this.jobs.exists(id))) throw notFound(id);
    if (input.cvId != null && input.resumeId != null) {
      throw new BadRequestException({
        code: 'cv_and_resume',
        message:
          'An application is sent with a CV or a tailored resume, not both',
      });
    }
    if (
      input.resumeId != null &&
      !(await this.jobs.isResumeOf(id, input.resumeId))
    ) {
      throw new BadRequestException({
        code: 'unknown_resume',
        message: `Resume ${input.resumeId} isn't one of this job's versions`,
      });
    }
    // One sent document: naming one clears the other
    const sent = {
      ...input,
      ...(input.cvId != null && { resumeId: null }),
      ...(input.resumeId != null && { cvId: null }),
    };
    try {
      return { application: await this.jobs.saveApplication(id, sent) };
    } catch (err) {
      const cause = (err as { cause?: { code?: string; constraint?: string } })
        .cause;
      if (cause?.code === FOREIGN_KEY_VIOLATION) {
        // A CV that isn't there (removed in another tab)
        if (cause.constraint === CV_FOREIGN_KEY) {
          throw new BadRequestException({
            code: 'unknown_cv',
            message: `CV ${input.cvId} no longer exists: pick another`,
          });
        }
        if (cause.constraint === RESUME_FOREIGN_KEY) {
          throw new BadRequestException({
            code: 'unknown_resume',
            message: `Resume ${input.resumeId} no longer exists: pick another`,
          });
        }
        // Deleted with its source between the check and the insert
        throw notFound(id);
      }
      throw err;
    }
  }
}

const notFound = (id: number) => new NotFoundException(`Job ${id} not found`);
