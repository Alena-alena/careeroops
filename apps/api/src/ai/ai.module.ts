import { Module } from '@nestjs/common';
import { MatchingModule } from '../matching/matching.module.js';
import { AiClient } from './ai-client.js';
import { AiRepository } from './ai.repository.js';
import { AiService } from './ai.service.js';
import { ExtractionService } from './extraction.service.js';
import { ExtractionsRepository } from './extractions.repository.js';
import { FitRepository } from './fit.repository.js';
import { FeedbackController } from './feedback.controller.js';
import { FitController } from './fit.controller.js';
import { FitService } from './fit.service.js';

// Model tasks through the AI service (services/ai, M6): the HTTP client, the
// monthly budget, the call log, and reading new and changed jobs in batches
// (IngestionModule starts it after each sync).
@Module({
  // The startup run waits for the fit's own startup refresh
  imports: [MatchingModule],
  controllers: [FitController, FeedbackController],
  providers: [
    AiClient,
    AiRepository,
    AiService,
    ExtractionService,
    ExtractionsRepository,
    FitRepository,
    FitService,
  ],
  // FitRepository: ResumeModule loads a job and the profile the same way
  exports: [
    AiService,
    AiRepository,
    ExtractionService,
    FitService,
    FitRepository,
  ],
})
export class AiModule {}
