import {
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { z } from 'zod';
import { MissesRepository } from './misses.repository.js';

const id = z.coerce.number().int().positive();

// Lines a check couldn't add, kept for the Sources page: each with why, how
// often it was checked, and how many open jobs of a company by that name a
// job-site search already brings in
@Controller('sources/misses')
export class MissesController {
  constructor(private readonly misses: MissesRepository) {}

  @Get()
  list() {
    return this.misses.list();
  }

  // Done with it: the line leaves the list (a later check may add it back)
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', { schema: id }) missId: number) {
    if (!(await this.misses.remove(missId))) {
      throw new NotFoundException(`No line ${missId} in the list`);
    }
  }
}
