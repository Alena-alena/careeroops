import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { aiHttpError } from '../ai/ai-http.js';
import { resumeContentSchema } from './resume-content.js';
import { ResumeService } from './resume.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

export const editBody = z.object({
  // The version this edit started from: one of the same job's
  basedOnId: z.number().int().positive().max(2_147_483_647),
  content: resumeContentSchema,
});

@Controller()
export class ResumeController {
  constructor(private readonly resumes: ResumeService) {}

  // The job's versions, newest first, without their text
  @Get('jobs/:id/resumes')
  list(@Param('id', { schema: idParam }) id: number) {
    return this.resumes.list(id);
  }

  // ?dryRun=true: what tailoring would cost and the month's budget, with no
  // model call. Without it: write a new version now. 404 for no such job;
  // 409 job_not_extracted, profile_no_facts or resume_running; the AI
  // errors as ai-http.ts maps them (402 budget_exceeded…)
  @Post('jobs/:id/resumes/tailor')
  async tailor(
    @Param('id', { schema: idParam }) id: number,
    @Query('dryRun', { schema: z.enum(['true', 'false']).optional() })
    dryRun?: 'true' | 'false',
  ) {
    try {
      return dryRun === 'true'
        ? await this.resumes.estimate(id)
        : await this.resumes.tailor(id);
    } catch (err) {
      throw aiHttpError(err);
    }
  }

  // My edit, saved as the next version. 404 for a version of another job;
  // 400 unknown_facts for a line citing what my profile doesn't hold
  @Post('jobs/:id/resumes')
  edit(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: editBody }) body: z.infer<typeof editBody>,
  ) {
    return this.resumes.edit(id, body.basedOnId, body.content);
  }

  // One version with its text
  @Get('resumes/:id')
  get(@Param('id', { schema: idParam }) id: number) {
    return this.resumes.get(id);
  }
}
