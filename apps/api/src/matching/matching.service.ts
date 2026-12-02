import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ProfileRepository } from '../profile/profile.repository.js';
import { MatchesRepository } from './matches.repository.js';
import { matcher } from './score.js';

// Jobs scored per database round trip
const PAGE = 500;

export type RelevanceJob = { title: string; locationRaw: string | null };

// Keeps job_matches up to date: after a profile save, after a sync, after
// the model read new jobs, and at startup. Counting is code only, so it is free to redo; it redoes only the
// rows whose profile version or job content changed.
@Injectable()
export class MatchingService implements OnApplicationBootstrap {
  private readonly logger = new Logger(MatchingService.name);
  // Refreshes run one after another: each starts from what the previous
  // left, so overlapping triggers (a save during a sync) never race
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly profiles: ProfileRepository,
    private readonly matches: MatchesRepository,
  ) {}

  // A migration or a crash may have left jobs unscored. In the background:
  // startup doesn't wait for it.
  onApplicationBootstrap(): void {
    void this.refresh();
  }

  // Never rejects: the profile save or the sync that asked for it has
  // already succeeded, and the next refresh catches up on a failure
  refresh(): Promise<void> {
    this.queue = this.queue.then(() =>
      this.run().catch((err: unknown) =>
        this.logger.warn(`Refreshing job matches failed: ${String(err)}`),
      ),
    );
    return this.queue;
  }

  // Whether a job from a board is worth keeping: no rule of the fit sets it
  // aside by its title and location line (no AI). A sync stores only these,
  // so the feed and the database hold my jobs, not a big company's every
  // opening. The board lists all its jobs on every sync, so a job dropped
  // today is stored the day a profile change makes it mine. Before the
  // profile is first saved, every job is kept
  async relevance(): Promise<(job: RelevanceJob) => boolean> {
    const profile = await this.profiles.get();
    if (profile.version === 0) return () => true;
    const score = matcher({
      skills: [],
      countries: profile.countries,
      workModes: profile.workModes,
      roles: profile.roles.map((r) => r.title),
    });
    return (job) =>
      score({ ...job, descriptionText: null, facts: null }).filteredBy === null;
  }

  private async run(): Promise<void> {
    const profile = await this.profiles.get();
    // Never saved: nothing to compare a job with
    if (profile.version === 0) return;
    const score = matcher({
      skills: profile.skills,
      countries: profile.countries,
      workModes: profile.workModes,
      roles: profile.roles.map((r) => r.title),
    });
    let afterId = 0;
    for (;;) {
      const page = await this.matches.stale(profile.version, afterId, PAGE);
      if (!page.length) return;
      await this.matches.save(
        profile.version,
        page.map((job) => ({ job, match: score(job) })),
      );
      afterId = page[page.length - 1].id;
    }
  }
}
