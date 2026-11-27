import { Module } from '@nestjs/common';
import { ProfileRepository } from '../profile/profile.repository.js';
import { MatchesRepository } from './matches.repository.js';
import { MatchingService } from './matching.service.js';

// How each job fits my profile, counted by code (M5). The profile and the
// sync both refresh it, so this module imports neither: it reads the
// profile through its own ProfileRepository (stateless, like every
// repository) and ProfileModule and IngestionModule import this one.
@Module({
  providers: [MatchingService, MatchesRepository, ProfileRepository],
  exports: [MatchingService],
})
export class MatchingModule {}
