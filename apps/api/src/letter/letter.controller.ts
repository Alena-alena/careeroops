import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { aiHttpError } from '../ai/ai-http.js';
import { LETTER_PARTS } from '../ai/extraction.js';
import { letterContentSchema } from './letter-content.js';
import { LetterService } from './letter.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

// Which texts to write: either or both, once each
export const writeBody = z
  .object({
    parts: z
      .array(z.enum(LETTER_PARTS))
      .min(1)
      .max(2)
      .refine((p) => new Set(p).size === p.length, 'A text is named twice'),
  })
  .default({ parts: [...LETTER_PARTS] });

export const editBody = z.object({
  // The version this edit started from: one of the same job's
  basedOnId: z.number().int().positive().max(2_147_483_647),
  content: letterContentSchema,
});

@Controller('jobs/:id/letters')
export class LetterController {
  constructor(private readonly letters: LetterService) {}

  // The job's versions, newest first, with their text
  @Get()
  list(@Param('id', { schema: idParam }) id: number) {
    return this.letters.list(id);
  }

  // ?dryRun=true: what writing would cost and the month's budget, with no
  // model call. Without it: write a new version now. 404 for no such job;
  // 409 profile_no_facts or letter_running; the AI errors as ai-http.ts
  // maps them (402 budget_exceeded…)
  // Body { parts: ['cover_letter', 'experience_summary'] }: the texts to
  // write (both when no body is sent)
  @Post('write')
  async write(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: writeBody }) body: z.infer<typeof writeBody>,
    @Query('dryRun', { schema: z.enum(['true', 'false']).optional() })
    dryRun?: 'true' | 'false',
  ) {
    try {
      return dryRun === 'true'
        ? await this.letters.estimate(id, body.parts)
        : await this.letters.write(id, body.parts);
    } catch (err) {
      throw aiHttpError(err);
    }
  }

  // My edit, saved as the next version. 404 for a version of another job;
  // 400 unknown_facts for a text citing what my profile no longer holds
  @Post()
  edit(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: editBody }) body: z.infer<typeof editBody>,
  ) {
    return this.letters.edit(id, body.basedOnId, body.content);
  }
}
