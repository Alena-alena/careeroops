import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { LetterController } from './letter.controller.js';
import { LetterService } from './letter.service.js';
import { LettersRepository } from './letters.repository.js';

// A cover letter and an experience summary written for a job: the model's
// versions and my edits of them
@Module({
  imports: [AiModule],
  controllers: [LetterController],
  providers: [LettersRepository, LetterService],
})
export class LetterModule {}
