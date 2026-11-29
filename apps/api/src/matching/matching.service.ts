import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ProfileRepository } from '../profile/profile.repository.js';
import { MatchesRepository } from './matches.repository.js';
import { matcher } from './score.js';

// One minimum per role title. Two roles may share a title (Senior and Mid
// Frontend Engineer): a job is below my minimum only when it is below every
// one of them, so the lowest counts. A role without a minimum lifts it.
export function lowestMinimums(
  roles: { title: string; minSalary: number | null }[],
): Record<string, number | null> {
  const lowest = new Map<string, number | null>();
  for (const { title, minSalary } of roles) {
    if (!lowest.has(title)) lowest.set(title, minSalary);
    else {
      const seen = lowest.get(title) ?? null;
      lowest.set(
        title,
        seen === null || minSalary === null ? null : Math.min(seen, minSalary),
      );
    }
  }
  return Object.fromEntries(lowest);
}

// Jobs scored per database round trip
const PAGE = 500;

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

  private async run(): Promise<void> {
    const profile = await this.profiles.get();
    // Never saved: nothing to compare a job with
    if (profile.version === 0) return;
    const score = matcher({
      skills: profile.skills,
      countries: profile.countries,
      workModes: profile.workModes,
      roles: profile.roles.map((r) => r.title),
      currency: profile.currency,
      minSalaries: lowestMinimums(profile.roles),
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
