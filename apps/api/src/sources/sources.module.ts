import { Module } from '@nestjs/common';
import {
  AdapterRegistry,
  SOURCE_ADAPTERS,
} from './adapters/adapter-registry.js';
import { AshbyAdapter } from './adapters/ashby.adapter.js';
import { GreenhouseAdapter } from './adapters/greenhouse.adapter.js';
import { ArbeitnowAdapter } from './adapters/arbeitnow.adapter.js';
import { HimalayasAdapter } from './adapters/himalayas.adapter.js';
import { DjinniAdapter } from './adapters/djinni.adapter.js';
import { JobicyAdapter } from './adapters/jobicy.adapter.js';
import { WorkableSearchAdapter } from './adapters/workable-search.adapter.js';
import { CareersPageAdapter } from './adapters/careers-page.adapter.js';
import { RemoteOkAdapter } from './adapters/remoteok.adapter.js';
import { RemotiveAdapter } from './adapters/remotive.adapter.js';
import { WeWorkRemotelyAdapter } from './adapters/weworkremotely.adapter.js';
import { LeverAdapter, LeverEuAdapter } from './adapters/lever.adapter.js';
import { PersonioAdapter } from './adapters/personio.adapter.js';
import { TeamtailorAdapter } from './adapters/teamtailor.adapter.js';
import { WorkableAdapter } from './adapters/workable.adapter.js';
import type { SourceAdapter } from './adapters/source-adapter.js';
import { ImportBatchesRepository } from './import-batches.repository.js';
import { ImportBatchesService } from './import-batches.service.js';
import { AggregatorWishesRepository } from './aggregator-wishes.repository.js';
import { AggregatorsController } from './aggregators.controller.js';
import { BoardFinder } from './board-finder.js';
import { MissesController } from './misses.controller.js';
import { MissesRepository } from './misses.repository.js';
import { SourcesController } from './sources.controller.js';
import { SourcesRepository } from './sources.repository.js';
import { SourcesService } from './sources.service.js';

@Module({
  controllers: [SourcesController, AggregatorsController, MissesController],
  providers: [
    SourcesService,
    SourcesRepository,
    BoardFinder,
    AggregatorWishesRepository,
    MissesRepository,
    ImportBatchesService,
    ImportBatchesRepository,
    GreenhouseAdapter,
    LeverAdapter,
    AshbyAdapter,
    HimalayasAdapter,
    PersonioAdapter,
    TeamtailorAdapter,
    WorkableAdapter,
    RemotiveAdapter,
    JobicyAdapter,
    RemoteOkAdapter,
    ArbeitnowAdapter,
    WeWorkRemotelyAdapter,
    LeverEuAdapter,
    WorkableSearchAdapter,
    CareersPageAdapter,
    DjinniAdapter,
    // Every adapter the app can use: a new board system is a class here
    {
      provide: SOURCE_ADAPTERS,
      inject: [
        GreenhouseAdapter,
        LeverAdapter,
        AshbyAdapter,
        HimalayasAdapter,
        PersonioAdapter,
        TeamtailorAdapter,
        WorkableAdapter,
        RemotiveAdapter,
        JobicyAdapter,
        RemoteOkAdapter,
        ArbeitnowAdapter,
        WeWorkRemotelyAdapter,
        LeverEuAdapter,
        WorkableSearchAdapter,
        CareersPageAdapter,
        DjinniAdapter,
      ],
      useFactory: (...adapters: SourceAdapter[]) => adapters,
    },
    AdapterRegistry,
  ],
  // The sync in IngestionModule reads sources and reaches boards through these
  exports: [SourcesRepository, AdapterRegistry],
})
export class SourcesModule {}
