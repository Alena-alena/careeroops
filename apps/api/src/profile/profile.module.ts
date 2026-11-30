import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { MatchingModule } from '../matching/matching.module.js';
import { CvsController } from './cvs.controller.js';
import { CvsRepository } from './cvs.repository.js';
import { CvsService } from './cvs.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileRepository } from './profile.repository.js';
import { SuggestionsController } from './suggestions.controller.js';
import { SuggestionsRepository } from './suggestions.repository.js';
import { SuggestionsService } from './suggestions.service.js';

// My profile (M4): facts, skills, target roles, where and how I work, and
// my CV files; from M7 the model's suggestions from those CVs, which I
// accept or reject one by one
@Module({
  // A save recounts every job's fit, then the model reads the jobs it lets in
  imports: [MatchingModule, AiModule],
  controllers: [ProfileController, CvsController, SuggestionsController],
  providers: [
    ProfileRepository,
    CvsRepository,
    CvsService,
    SuggestionsRepository,
    SuggestionsService,
  ],
  exports: [ProfileRepository],
})
export class ProfileModule {}
