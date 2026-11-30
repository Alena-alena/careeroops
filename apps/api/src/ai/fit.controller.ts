import { Controller, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { aiHttpError } from './ai-http.js';
import { FitService } from './fit.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

@Controller('jobs')
export class FitController {
  constructor(private readonly fit: FitService) {}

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
      return dryRun === 'true'
        ? await this.fit.estimate(id)
        : await this.fit.assess(id);
    } catch (err) {
      throw aiHttpError(err);
    }
  }
}
