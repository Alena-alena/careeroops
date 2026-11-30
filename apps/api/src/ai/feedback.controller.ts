import { Body, Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { FitService } from './fit.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

// Agree, or disagree with a verdict of my own and why. A comment is
// optional; a blank one is none
export const feedbackBody = z
  .discriminatedUnion('agree', [
    z.object({ agree: z.literal(true) }),
    z.object({
      agree: z.literal(false),
      myVerdict: z.enum(['ready', 'not_yet']),
    }),
  ])
  .and(
    z.object({
      comment: z
        .string()
        .trim()
        .max(1_000)
        .nullish()
        .transform((v) => v || null),
    }),
  );

// My feedback on the AI's assessments (M7): what the AI quality page
// measures agreement from
@Controller('assessments')
export class FeedbackController {
  constructor(private readonly fit: FitService) {}

  // 200 the saved feedback; 404 no such assessment; 400 same_verdict
  @Put(':id/feedback')
  save(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: feedbackBody }) body: z.infer<typeof feedbackBody>,
  ) {
    return this.fit.saveFeedback(id, {
      agree: body.agree,
      myVerdict: body.agree ? null : body.myVerdict,
      comment: body.comment,
    });
  }

  @Delete(':id/feedback')
  @HttpCode(204)
  remove(@Param('id', { schema: idParam }) id: number) {
    return this.fit.deleteFeedback(id);
  }
}
