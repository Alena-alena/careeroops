import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { SyncService } from './sync.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

@Controller('sources')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  // 200 with the finished run and its counts. The sync runs while the
  // request waits: ~1 s for a large board, fine until the daily schedule.
  @Post(':id/sync')
  @HttpCode(200)
  syncSource(@Param('id', { schema: idParam }) id: number) {
    return this.sync.syncSource(id);
  }
}
