import type { sourceProvider } from '../db/schema.js';

// The providers of the source_provider enum, so the two never drift apart
export type Provider = (typeof sourceProvider.enumValues)[number];

export type BoardLink = { provider: Provider; boardId: string };

// Board IDs seen so far: `stripe`, `wizinc`, `sourcegraph91`, `mistral.ai`
const BOARD_ID = /^[a-z0-9][a-z0-9._-]*$/;

// Reads the job board out of a pasted link: a board page, a job page on it,
// or the board's API URL. Anything else, a company's own careers page
// included, returns null: finding the board behind such a page is later work.
export function parseBoardLink(input: string): BoardLink | null {
  const text = input.trim();
  let url: URL;
  try {
    // People paste "jobs.lever.co/x" without the scheme
    url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`,
    );
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const host = url.hostname.toLowerCase();
  const [first, second, third] = url.pathname.split('/').filter(Boolean);

  switch (host) {
    case 'boards.greenhouse.io':
    case 'job-boards.greenhouse.io':
      // The embed form keeps the board in a query parameter
      if (first === 'embed') {
        return board('greenhouse', url.searchParams.get('for'));
      }
      return board('greenhouse', first);
    case 'boards-api.greenhouse.io':
      return first === 'v1' && second === 'boards'
        ? board('greenhouse', third)
        : null;
    case 'jobs.lever.co':
      return board('lever', first);
    case 'jobs.ashbyhq.com':
      return board('ashby', first);
    default:
      return null;
  }
}

function board(
  provider: Provider,
  id: string | null | undefined,
): BoardLink | null {
  // Board IDs are case-insensitive (`ElevenLabs` and `elevenlabs` are one
  // board), and the unique key on sources needs one spelling
  const boardId = id?.toLowerCase();
  return boardId && BOARD_ID.test(boardId) ? { provider, boardId } : null;
}
