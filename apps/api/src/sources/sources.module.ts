import { Module } from '@nestjs/common';
import { GreenhouseClient } from './greenhouse.client.js';
import { SourcesController } from './sources.controller.js';
import { SourcesRepository } from './sources.repository.js';
import { SourcesService } from './sources.service.js';

@Module({
  controllers: [SourcesController],
  providers: [SourcesService, SourcesRepository, GreenhouseClient],
})
export class SourcesModule {}
