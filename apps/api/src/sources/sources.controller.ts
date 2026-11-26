import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { SourcesService } from './sources.service.js';

// The pipe in setupApp validates against this; a bad body is a 400
const checkBody = z.object({ link: z.string().trim().min(1).max(2_000) });

@Controller('sources')
export class SourcesController {
  constructor(private readonly sources: SourcesService) {}

  // 200, not 201: a check creates nothing, every answer is in the body
  @Post('check')
  @HttpCode(200)
  check(@Body({ schema: checkBody }) body: z.infer<typeof checkBody>) {
    return this.sources.check(body.link);
  }
}
