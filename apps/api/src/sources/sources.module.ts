import { Module } from '@nestjs/common';
import {
  AdapterRegistry,
  SOURCE_ADAPTERS,
} from './adapters/adapter-registry.js';
import { GreenhouseAdapter } from './adapters/greenhouse.adapter.js';
import { SourcesController } from './sources.controller.js';
import { SourcesRepository } from './sources.repository.js';
import { SourcesService } from './sources.service.js';

@Module({
  controllers: [SourcesController],
  providers: [
    SourcesService,
    SourcesRepository,
    GreenhouseAdapter,
    // Every adapter the app can use; Lever and Ashby join this list in M7
    {
      provide: SOURCE_ADAPTERS,
      inject: [GreenhouseAdapter],
      useFactory: (greenhouse: GreenhouseAdapter) => [greenhouse],
    },
    AdapterRegistry,
  ],
  // The sync in IngestionModule reads sources and reaches boards through these
  exports: [SourcesRepository, AdapterRegistry],
})
export class SourcesModule {}
