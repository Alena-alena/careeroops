import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { ImportBatchesService } from './import-batches.service.js';
import { SourcesService } from './sources.service.js';

// The pipe in setupApp validates against these; a mismatch is a 400
const linkBody = z.object({ link: z.string().trim().min(1).max(2_000) });
// Up to 50 links are checked while the page waits (about 10 s at 5 at a
// time); longer lists, up to 1000, in the background (import-batches)
const link = z.string().trim().min(1).max(2_000);
const batchBody = z.object({ links: z.array(link).min(1).max(50) });
const importBody = z.object({ links: z.array(link).min(1).max(1_000) });
const pausedBody = z.object({ paused: z.boolean() });
// Path params arrive as strings: coerce turns "12" into 12, "abc" fails.
// The max is Postgres' integer limit: a bigger id can't exist, and sending
// it would make Postgres fail the query with a 500 instead of a 400.
const idParam = z.coerce.number().int().positive().max(2_147_483_647);

@Controller('sources')
export class SourcesController {
  constructor(
    private readonly sources: SourcesService,
    private readonly imports: ImportBatchesService,
  ) {}

  @Get()
  list() {
    return this.sources.list();
  }

  // 201 with the new source; 409 if it exists, 422 if the link is no board
  @Post()
  add(@Body({ schema: linkBody }) body: z.infer<typeof linkBody>) {
    return this.sources.add(body.link);
  }

  // 200, not 201: a check creates nothing, every answer is in the body
  @Post('check')
  @HttpCode(200)
  check(@Body({ schema: linkBody }) body: z.infer<typeof linkBody>) {
    return this.sources.check(body.link);
  }

  // 200 with one result per link, in order. A board that did not answer is
  // `unavailable` on its line instead of a 502 for the whole list.
  @Post('check-batch')
  @HttpCode(200)
  checkBatch(@Body({ schema: batchBody }) body: z.infer<typeof batchBody>) {
    return this.sources.checkBatch(body.links);
  }

  // A list of up to 1000 links, checked in the background: 202 with the
  // list (status running); poll import-batches/latest. 409 import_busy
  // while another list is being checked.
  @Post('import-batches')
  @HttpCode(202)
  startImport(@Body({ schema: importBody }) body: z.infer<typeof importBody>) {
    return this.imports.start(body.links);
  }

  // The newest list: { batch, counts, items } (items once it is done), or
  // { batch: null } before the first one
  @Get('import-batches/latest')
  async latestImport() {
    return (await this.imports.latest()) ?? { batch: null };
  }

  // Closes a finished list; 404 if there is none or it still runs
  @Delete('import-batches/:id')
  @HttpCode(204)
  removeImport(@Param('id', { schema: idParam }) id: number) {
    return this.imports.remove(id);
  }

  // Pause and resume are one field of the source, so one PATCH
  @Patch(':id')
  setPaused(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: pausedBody }) body: z.infer<typeof pausedBody>,
  ) {
    return this.sources.setPaused(id, body.paused);
  }

  // 200 with { deletedJobs, keptJobs }: the page can say what stayed
  @Delete(':id')
  remove(@Param('id', { schema: idParam }) id: number) {
    return this.sources.remove(id);
  }
}
