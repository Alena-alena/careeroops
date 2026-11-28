import {
  DuplicateSourceError,
  type SourcesRepository,
} from '../sources/sources.repository.js';
import type { BoardLink } from '../sources/board-link.js';

// Public job boards with steady lists of engineering jobs, one per ATS the
// radar reads, so a fresh install has a feed after its first sync. Checked
// by hand; a board that closes only makes its sync fail.
export const DEMO_SOURCES: (BoardLink & { company: string })[] = [
  { provider: 'greenhouse', boardId: 'vercel', company: 'Vercel' },
  { provider: 'greenhouse', boardId: 'gitlab', company: 'GitLab' },
  { provider: 'greenhouse', boardId: 'elastic', company: 'Elastic' },
  { provider: 'ashby', boardId: 'posthog', company: 'PostHog' },
  { provider: 'ashby', boardId: 'supabase', company: 'Supabase' },
  { provider: 'lever', boardId: 'spotify', company: 'Spotify' },
];

// Adds the demo boards that aren't there yet; safe to run again
export async function seedDemoSources(
  repository: Pick<SourcesRepository, 'create'>,
): Promise<{ added: string[]; existing: string[] }> {
  const added: string[] = [];
  const existing: string[] = [];
  for (const { company, ...board } of DEMO_SOURCES) {
    try {
      await repository.create(board, company);
      added.push(company);
    } catch (err) {
      if (!(err instanceof DuplicateSourceError)) throw err;
      existing.push(company);
    }
  }
  return { added, existing };
}
