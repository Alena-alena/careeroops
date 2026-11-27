import { Module } from '@nestjs/common';
import { CvsController } from './cvs.controller.js';
import { CvsRepository } from './cvs.repository.js';
import { CvsService } from './cvs.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileRepository } from './profile.repository.js';

// My profile (M4): facts, skills, target roles, where and how I work, and
// my CV files
@Module({
  controllers: [ProfileController, CvsController],
  providers: [ProfileRepository, CvsRepository, CvsService],
  exports: [ProfileRepository],
})
export class ProfileModule {}
