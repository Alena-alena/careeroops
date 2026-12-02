import { Controller, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { aiHttpError } from './ai-http.js';
import { AiService } from './ai.service.js';
import { ExtractionService } from './extraction.service.js';
import { notRead } from './not-read.js';
import { FitService } from './fit.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

@Controller('jobs')
export class FitController {
  constructor(
    private readonly fit: FitService,
    private readonly extraction: ExtractionService,
    private readonly ai: AiService,
  ) {}

  // Reads the posting with the model now: a job the radar didn't read (an
  // old posting, one set aside). 204 when read; 404 for no open job; the
  // AI errors as ai-http.ts maps them. Then it can be assessed
  @Post(':id/read')
  @HttpCode(204)
  async read(@Param('id', { schema: idParam }) id: number): Promise<void> {
    try {
      await this.extraction.readOne(id);
    } catch (err) {
      throw aiHttpError(err);
    }
  }

  // ?dryRun=true: what assessing the job would cost and the month's budget,
  // with no model call. Without it: assess it now and answer the new
  // assessment with what it cost. 404 for no such job; 409
  // job_not_extracted, profile_no_facts or assessment_running; the AI
  // errors as ai-http.ts maps them (402 budget_exceeded…)
  @Post(':id/assess')
  async assess(
    @Param('id', { schema: idParam }) id: number,
    @Query('dryRun', { schema: z.enum(['true', 'false']).optional() })
    dryRun?: 'true' | 'false',
  ) {
    try {
      // A job the AI hasn't read is read first, in the same click: priced
      // by past calls, then read and assessed
      if (dryRun === 'true') {
        return await this.fit
          .estimate(id)
          .catch((err: unknown) =>
            notRead(err)
              ? this.ai.estimateFromHistory(['extract_job', 'assess_fit'])
              : Promise.reject(err),
          );
      }
      return await this.fit.assess(id).catch(async (err: unknown) => {
        if (!notRead(err)) throw err;
        await this.extraction.readOne(id);
        return this.fit.assess(id);
      });
    } catch (err) {
      throw aiHttpError(err);
    }
  }
}
