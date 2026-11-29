import { Module } from '@nestjs/common';
import { AiClient } from './ai-client.js';
import { AiRepository } from './ai.repository.js';
import { AiService } from './ai.service.js';

// Model tasks through the AI service (services/ai, M6): the HTTP client, the
// monthly budget and the call log. The extraction of new and changed jobs
// uses AiService in the next step.
@Module({
  providers: [AiClient, AiRepository, AiService],
  exports: [AiService],
})
export class AiModule {}
