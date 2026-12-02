import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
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

export const refreshBody = z.object({
  basedOnId: z.number().int().positive().max(2_147_483_647),
});

// The email and/or name for this job's resumes; null: my default, left
// out: as it is
export const pickBody = z
  .object({
    email: z.email().max(200).nullable().optional(),
    fullName: z.string().trim().min(1).max(120).nullable().optional(),
  })
  .refine((b) => b.email !== undefined || b.fullName !== undefined, {
    message: 'Send an email, a name or both',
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

  // A version made again from my profile as it is now, with no model call:
  // titles, companies, dates, projects and education from the facts. 404
  // for a version of another job
  @Post('jobs/:id/resumes/refresh')
  refresh(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: refreshBody }) body: z.infer<typeof refreshBody>,
  ) {
    return this.resumes.refresh(id, body.basedOnId);
  }

  // The email and/or name this job's resumes show: ones of my contact, or
  // null for my default. 204; 400 unknown_email / unknown_name; 404 for no
  // such job
  @Put('jobs/:id/resumes/contact')
  @HttpCode(204)
  setContact(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: pickBody }) body: z.infer<typeof pickBody>,
  ) {
    return this.resumes.setContact(id, body);
  }

  // One version with its text
  @Get('resumes/:id')
  get(@Param('id', { schema: idParam }) id: number) {
    return this.resumes.get(id);
  }
}
