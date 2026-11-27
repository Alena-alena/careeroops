import { Module } from '@nestjs/common';
import {
  AdapterRegistry,
  SOURCE_ADAPTERS,
} from './adapters/adapter-registry.js';
import { AshbyAdapter } from './adapters/ashby.adapter.js';
import { GreenhouseAdapter } from './adapters/greenhouse.adapter.js';
import { HimalayasAdapter } from './adapters/himalayas.adapter.js';
import { LeverAdapter } from './adapters/lever.adapter.js';
import type { SourceAdapter } from './adapters/source-adapter.js';
import { ImportBatchesRepository } from './import-batches.repository.js';
import { ImportBatchesService } from './import-batches.service.js';
import { BoardFinder } from './board-finder.js';
import { SourcesController } from './sources.controller.js';
import { SourcesRepository } from './sources.repository.js';
import { SourcesService } from './sources.service.js';

@Module({
  controllers: [SourcesController],
  providers: [
    SourcesService,
    SourcesRepository,
    BoardFinder,
    ImportBatchesService,
    ImportBatchesRepository,
    GreenhouseAdapter,
    LeverAdapter,
    AshbyAdapter,
    HimalayasAdapter,
    // Every adapter the app can use: a new board system is a class here
    {
      provide: SOURCE_ADAPTERS,
      inject: [GreenhouseAdapter, LeverAdapter, AshbyAdapter, HimalayasAdapter],
      useFactory: (...adapters: SourceAdapter[]) => adapters,
    },
    AdapterRegistry,
  ],
  // The sync in IngestionModule reads sources and reaches boards through these
  exports: [SourcesRepository, AdapterRegistry],
})
export class SourcesModule {}
