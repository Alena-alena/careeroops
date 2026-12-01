import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { applicationStatus } from '../db/schema.js';
import { feedFilters, feedQuery } from './feed.js';
import { JobsService } from './jobs.service.js';

// Path params arrive as strings; the max is Postgres' integer limit
const idParam = z.coerce.number().int().positive().max(2_147_483_647);

// PUT replaces the status and the note: null clears one. An empty or blank note is no
// note. Both null removes my mark from the job.
const applicationBody = z.object({
  status: z.enum(applicationStatus.enumValues).nullable(),
  note: z
    .string()
    .trim()
    .max(5_000)
    .nullable()
    .transform((v) => v || null),
  // The CV I sent; null for none. Left out, it stays as it was.
  cvId: idParam.nullable().optional(),
  // Or the resume version tailored to this job (S2); setting one clears
  // the other
  resumeId: idParam.nullable().optional(),
});

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  // { items, nextCursor }: pass nextCursor back as ?cursor= for the next page
  @Get()
  feed(@Query({ schema: feedQuery }) query: z.infer<typeof feedQuery>) {
    return this.jobs.feed(query);
  }

  // Declared before :id, or "facets" would be read as an id
  @Get('facets')
  facets(@Query({ schema: feedFilters }) filters: z.infer<typeof feedFilters>) {
    return this.jobs.facets(filters);
  }

  @Get(':id')
  get(@Param('id', { schema: idParam }) id: number) {
    return this.jobs.get(id);
  }

  @Put(':id/application')
  saveApplication(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: applicationBody }) body: z.infer<typeof applicationBody>,
  ) {
    return this.jobs.saveApplication(id, body);
  }
}
