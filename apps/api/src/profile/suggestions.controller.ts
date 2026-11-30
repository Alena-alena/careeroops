import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { SuggestionsService } from './suggestions.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

// { data? }: the item as I edited it; left out, accepted as suggested
const acceptBody = z.object({ data: z.unknown().optional() }).optional();

@Controller('profile')
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  // ?dryRun=true: what reading the CV would cost, and the month's budget,
  // with no model call. Without it: read the CV, and answer the new pending
  // suggestions with what the call cost
  @Post('cvs/:id/analyse')
  analyse(
    @Param('id', { schema: idParam }) id: number,
    @Query('dryRun', { schema: z.enum(['true', 'false']).optional() })
    dryRun?: 'true' | 'false',
  ) {
    return dryRun === 'true'
      ? this.suggestions.estimate(id)
      : this.suggestions.analyse(id);
  }

  // Pending suggestions, newest first
  @Get('suggestions')
  list() {
    return this.suggestions.list();
  }

  // 200 { suggestion, profile }; 409 suggestion_decided once accepted or
  // rejected; 400 for an edit outside the profile's limits
  @Post('suggestions/:id/accept')
  accept(
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: acceptBody }) body: z.infer<typeof acceptBody>,
  ) {
    return this.suggestions.accept(id, body?.data);
  }

  // Off the list without a verdict: unlike Reject, a later read may suggest
  // it again. 204; 404 no such suggestion; 409 suggestion_decided
  @Delete('suggestions/:id')
  @HttpCode(204)
  remove(@Param('id', { schema: idParam }) id: number) {
    return this.suggestions.remove(id);
  }

  // ?kind=fact|skill|role: every pending suggestion of that kind, e.g. what
  // is left of an older CV's read. { removed }
  @Delete('suggestions')
  removeAll(
    @Query('kind', { schema: z.enum(['fact', 'skill', 'role']) })
    kind: 'fact' | 'skill' | 'role',
  ) {
    return this.suggestions.removeAll(kind);
  }

  @Post('suggestions/:id/reject')
  reject(@Param('id', { schema: idParam }) id: number) {
    return this.suggestions.reject(id);
  }
}
