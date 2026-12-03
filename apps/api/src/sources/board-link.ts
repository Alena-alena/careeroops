import type { sourceProvider } from '../db/schema.js';

// The providers of the source_provider enum, so the two never drift apart
export type Provider = (typeof sourceProvider.enumValues)[number];

export type BoardLink = { provider: Provider; boardId: string };

// Providers whose jobs come from many companies: their copy of a job loses
// to the company's own posting (JobsRepository.linkDuplicates)
export const AGGREGATORS: readonly Provider[] = [
  'himalayas',
  'remotive',
  'jobicy',
  'remoteok',
  'arbeitnow',
  'weworkremotely',
  'workable_search',
  'djinni',
];

// Teamtailor's own subdomains, not a company's career site
const TEAMTAILOR_OWN = new Set(['www', 'app', 'api', 'support', 'docs']);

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

  // www.arbeitnow.com and arbeitnow.com are one site
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const [first, second, third] = url.pathname.split('/').filter(Boolean);

  // Systems that give each company a subdomain: acme.jobs.personio.de (or
  // .com), acme.teamtailor.com
  const personio = /^([^.]+)\.jobs\.personio\.(?:de|com)$/.exec(host);
  if (personio) return board('personio', personio[1]);
  const teamtailor = /^([^.]+)\.teamtailor\.com$/.exec(host);
  if (teamtailor && !TEAMTAILOR_OWN.has(teamtailor[1])) {
    return board('teamtailor', teamtailor[1]);
  }

  switch (host) {
    case 'boards.greenhouse.io':
    case 'job-boards.greenhouse.io':
    // Greenhouse's EU-hosted boards: the same board API reads them
    case 'boards.eu.greenhouse.io':
    case 'job-boards.eu.greenhouse.io':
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
    case 'jobs.eu.lever.co':
      return board('lever_eu', first);
    case 'jobs.ashbyhq.com':
      return board('ashby', first);
    case 'apply.workable.com':
      // A job's short link (/j/CODE) names no account; the widget API's
      // URL keeps it after /accounts/
      if (first === 'j') return null;
      if (first === 'api') {
        const parts = url.pathname.split('/').filter(Boolean);
        const at = parts.indexOf('accounts');
        return at >= 0 ? board('workable', parts[at + 1]) : null;
      }
      return board('workable', first);
    case 'himalayas.app':
      // Only the API's search link: the site's own pages sit behind a bot
      // check, so their URLs can't be read reliably
      return first === 'jobs' && second === 'api' && third === 'search'
        ? himalayasSearch(url.searchParams)
        : null;
    // The other aggregators: their API's link is the saved search, as the
    // Searches on job sites form builds it
    case 'remotive.com':
      return first === 'api' && second === 'remote-jobs'
        ? search('remotive', url.searchParams, ['search', 'category'])
        : null;
    case 'jobicy.com':
      // The current endpoint, and the v2 one it replaced
      return first === 'api' &&
        (second === 'jobs' || (second === 'v2' && third === 'remote-jobs'))
        ? search('jobicy', url.searchParams, ['tag', 'geo', 'industry'])
        : null;
    case 'remoteok.com':
    case 'remoteok.io':
      return first === 'api'
        ? search('remoteok', url.searchParams, ['tag'], ['tag'])
        : null;
    case 'arbeitnow.com':
      // Its API has no search: the radar reads the newest pages and keeps
      // the jobs these filters (ours, not the site's) let through
      return first === 'api' && second === 'job-board-api'
        ? search(
            'arbeitnow',
            url.searchParams,
            ['q', 'location', 'remote'],
            ['q', 'location'],
          )
        : null;
    case 'jobs.workable.com':
      // The job search across every Workable board: its API link, or the
      // site's own search page with the same query and location
      return (first === 'api' && second === 'v1' && third === 'jobs') ||
        first === 'search'
        ? search(
            'workable_search',
            url.searchParams,
            ['query', 'location', 'workplace'],
            ['query'],
          )
        : null;
    case 'djinni.co':
      // Its search page: keywords (all of them, or a main skill) and the
      // filters the form offers; paging is the adapter's
      return first === 'jobs' && !second
        ? search('djinni', url.searchParams, DJINNI_KEYS, [
            'all_keywords',
            'primary_keyword',
          ])
        : null;
    default:
      return null;
  }
}

const DJINNI_KEYS = [
  'all_keywords',
  'primary_keyword',
  'exp_level',
  'employment',
  'region',
  'english_level',
] as const;

// A saved search on an aggregator as one canonical string, its boardId:
// only `keys`, in that order, values trimmed and lower-case, a list sorted,
// so the same search pasted twice is one source ("search=react"). One of
// `required` must be set, or it would be the whole site.
function search(
  provider: Provider,
  params: URLSearchParams,
  keys: readonly string[],
  required: readonly string[] = keys,
): BoardLink | null {
  const kept = new URLSearchParams();
  for (const key of keys) {
    const values = params
      .getAll(key)
      .flatMap((v) => v.split(','))
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
    if (values.length === 0) continue;
    kept.set(
      key,
      key === 'search' || key === 'q' || key === 'all_keywords'
        ? values.join(' ')
        : [...new Set(values)].sort().join(','),
    );
  }
  if (!required.some((k) => kept.has(k))) return null;
  return { provider, boardId: kept.toString() };
}

// The search parameters a Himalayas source keeps; paging and sorting are the
// adapter's, so they are dropped. Values listed in their docs.
const HIMALAYAS_KEYS = [
  'q',
  'country',
  'seniority',
  'employment_type',
  'worldwide',
  'exclude_worldwide',
  'timezone',
] as const;

// A Himalayas search as one canonical string, the source's boardId: keys in
// a fixed order, values trimmed, so the same search pasted twice is one
// source ("country=PL&q=typescript"). Without keywords or a country it
// would be every remote job on the site: refused.
function himalayasSearch(params: URLSearchParams): BoardLink | null {
  const kept = new URLSearchParams();
  for (const key of HIMALAYAS_KEYS) {
    const values = params
      .getAll(key)
      .flatMap((v) => v.split(','))
      .map((v) => v.trim())
      .filter(Boolean);
    if (values.length === 0) continue;
    // One spelling for the same search: lower-case keywords, sorted lists
    const value =
      key === 'q'
        ? values.join(' ').toLowerCase()
        : [...new Set(values)].sort().join(',');
    // A country code is upper-case (PL); a name or slug is left as given
    kept.set(
      key,
      key === 'country' && value.length === 2 ? value.toUpperCase() : value,
    );
  }
  if (!kept.has('q') && !kept.has('country')) return null;
  return { provider: 'himalayas', boardId: kept.toString() };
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
