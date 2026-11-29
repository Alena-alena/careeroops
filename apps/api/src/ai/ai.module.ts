import { Module } from '@nestjs/common';
import { MatchingModule } from '../matching/matching.module.js';
import { AiClient } from './ai-client.js';
import { AiRepository } from './ai.repository.js';
import { AiService } from './ai.service.js';
import { ExtractionService } from './extraction.service.js';
import { ExtractionsRepository } from './extractions.repository.js';

// Model tasks through the AI service (services/ai, M6): the HTTP client, the
// monthly budget, the call log, and reading new and changed jobs in batches
// (IngestionModule starts it after each sync).
@Module({
  // The startup run waits for the fit's own startup refresh
  imports: [MatchingModule],
  providers: [
    AiClient,
    AiRepository,
    AiService,
    ExtractionService,
    ExtractionsRepository,
  ],
  exports: [AiService, ExtractionService],
})
export class AiModule {}
