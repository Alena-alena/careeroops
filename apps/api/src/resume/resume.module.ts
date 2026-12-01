import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { ContactController } from './contact.controller.js';
import { ContactRepository } from './contact.repository.js';
import { ResumeController } from './resume.controller.js';
import { ResumeService } from './resume.service.js';
import { ResumesRepository } from './resumes.repository.js';

// Resumes tailored to a job (S2, decision 012): my contact details for
// their head, the model's versions and my edits of them
@Module({
  imports: [AiModule],
  controllers: [ContactController, ResumeController],
  providers: [ContactRepository, ResumesRepository, ResumeService],
  exports: [ContactRepository],
})
export class ResumeModule {}
