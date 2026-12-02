import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AiService, type FitEstimate } from '../ai/ai.service.js';
import { ExtractionService } from '../ai/extraction.service.js';
import type { LetterPart, Letter as WrittenLetter } from '../ai/extraction.js';
import { FitRepository } from '../ai/fit.repository.js';
import { notRead } from '../ai/not-read.js';
import { citedFactIds, type LetterContent } from './letter-content.js';
import { LettersRepository, type Letter } from './letters.repository.js';

// The model's answer (snake_case) as the letter is stored and edited
export function toContent(l: WrittenLetter): LetterContent {
  const text = (t: NonNullable<WrittenLetter['cover_letter']>) => ({
    text: t.text.trim(),
    factIds: t.fact_ids,
  });
  return {
    ...(l.cover_letter ? { coverLetter: text(l.cover_letter) } : {}),
    ...(l.experience_summary
      ? { experienceSummary: text(l.experience_summary) }
      : {}),
  };
}

// A cover letter, an experience summary or both for a job: the model writes them
// from my facts (write, after its cost is shown by estimate), I edit them,
// and every save is a new version, as resumes are (decision 012).
@Injectable()
export class LetterService {
  // Jobs being written for now: a second click doesn't pay twice
  private readonly running = new Set<number>();

  constructor(
    private readonly ai: AiService,
    private readonly extraction: ExtractionService,
    private readonly fit: FitRepository,
    private readonly repo: LettersRepository,
  ) {}

  // What writing would cost, and the month's budget. A job the AI hasn't
  // read is read first, so both are priced, by past calls
  async estimate(jobId: number, parts: LetterPart[]): Promise<FitEstimate> {
    try {
      const { job, profile } = await this.input(jobId);
      return await this.ai.estimateLetter(job, profile, {
        parts,
        posting: await this.fit.posting(jobId),
      });
    } catch (err) {
      if (!notRead(err)) throw err;
      return this.ai.estimateFromHistory(['extract_job', 'write_letter']);
    }
  }

  // A new version written by the model. 409 letter_running while one is
  // being written for the job; AiError for a refused or failed call
  async write(jobId: number, parts: LetterPart[]): Promise<Letter> {
    if (this.running.has(jobId)) throw running(jobId);
    this.running.add(jobId);
    try {
      // Not read by the AI yet: read now, in the same click
      await this.input(jobId).catch(async (err: unknown) => {
        if (!notRead(err)) throw err;
        await this.extraction.readOne(jobId);
      });
      const { job, profile } = await this.input(jobId);
      const { letter, call } = await this.ai.writeLetter(job, profile, {
        parts,
        posting: await this.fit.posting(jobId),
      });
      const saved = await this.repo.saveWritten(
        call,
        jobId,
        profile.version,
        toContent(letter),
      );
      if (!saved) throw new NotFoundException(`Job ${jobId} not found`);
      return saved;
    } finally {
      this.running.delete(jobId);
    }
  }

  // My edit of one of the job's versions, saved as the next version. 404
  // for a version of another job; 400 unknown_facts when it cites a fact my
  // profile no longer holds
  async edit(
    jobId: number,
    basedOnId: number,
    content: LetterContent,
  ): Promise<Letter> {
    const base = await this.repo.get(basedOnId);
    if (base?.jobId !== jobId) {
      throw new NotFoundException(
        `Job ${jobId} has no letter version ${basedOnId}`,
      );
    }
    const { facts } = await this.fit.profile();
    const have = new Set(facts.map((f) => f.id));
    const unknown = [...citedFactIds(content)].filter((id) => !have.has(id));
    if (unknown.length) {
      throw new BadRequestException({
        code: 'unknown_facts',
        message: `Facts ${unknown.join(', ')} are no longer in your profile`,
      });
    }
    // Made from the same facts as the version it started from
    const saved = await this.repo.saveEdit(
      jobId,
      basedOnId,
      base.profileVersion,
      content,
    );
    if (!saved) throw new NotFoundException(`Job ${jobId} not found`);
    return saved;
  }

  // The job's versions, newest first, and whether one is being written now
  async list(jobId: number): Promise<{ running: boolean; versions: Letter[] }> {
    return {
      running: this.running.has(jobId),
      versions: await this.repo.list(jobId),
    };
  }

  // As ResumeService reads it: the job as the model read it, and my facts
  private async input(jobId: number) {
    const [found, profile] = await Promise.all([
      this.fit.job(jobId),
      this.fit.profile(),
    ]);
    if (found === 'missing') {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
    if (found === 'not_extracted') {
      throw new ConflictException({
        code: 'job_not_extracted',
        message: `Job ${jobId} isn't read by the model yet: a letter is written to that reading`,
      });
    }
    if (!profile.facts.length) {
      throw new ConflictException({
        code: 'profile_no_facts',
        message:
          'Add facts to the profile first: a letter is written from them',
      });
    }
    return { job: found, profile };
  }
}

const running = (jobId: number) =>
  new ConflictException({
    code: 'letter_running',
    message: `A letter for job ${jobId} is being written already`,
  });
