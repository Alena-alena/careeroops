import { Module } from '@nestjs/common';
import { ContactController } from './contact.controller.js';
import { ContactRepository } from './contact.repository.js';

// Resumes tailored to a job (S2). So far my contact details for their head;
// tailoring, versions and export come next (decision 012)
@Module({
  controllers: [ContactController],
  providers: [ContactRepository],
  exports: [ContactRepository],
})
export class ResumeModule {}
