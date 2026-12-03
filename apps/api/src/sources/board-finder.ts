import { lookup as lookupCb, type LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Injectable } from '@nestjs/common';
import { Agent } from 'undici';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import { jobLinks } from './adapters/careers-page.adapter.js';
import { parseBoardLink, type BoardLink, type Provider } from './board-link.js';

// Company boards a name is tried on: the systems whose board ID is usually
// the company's name. Himalayas is an aggregator, never a company's board.
const PROVIDERS: Provider[] = [
  'greenhouse',
  'lever',
  'ashby',
  'personio',
  'teamtailor',
  'workable',
];
// Guesses per line: each is up to 6 requests, sent at once, so a name
// costs at most 18
const MAX_GUESSES = 3;
// A careers page is read up to here: links to the board are near the top or
// in the job list, and a page can be megabytes of scripts
const PAGE_BYTES = 1_000_000;
const PAGE_TIMEOUT_MS = 8_000;
// http → https, www → no www, /careers → /en/careers: a few hops at most
const MAX_REDIRECTS = 3;
// A page linking to fewer jobs of its own isn't taken for a careers page
const MIN_JOB_LINKS = 2;

// The public address of a board: what the form adds, and what a person opens
export function boardUrl({ provider, boardId }: BoardLink): string {
  switch (provider) {
    case 'greenhouse':
      return `https://job-boards.greenhouse.io/${boardId}`;
    case 'lever':
      return `https://jobs.lever.co/${boardId}`;
    case 'lever_eu':
      return `https://jobs.eu.lever.co/${boardId}`;
    case 'ashby':
      return `https://jobs.ashbyhq.com/${boardId}`;
    case 'himalayas':
      return `https://himalayas.app/jobs/api/search?${boardId}`;
    case 'personio':
      return `https://${boardId}.jobs.personio.de`;
    case 'teamtailor':
      return `https://${boardId}.teamtailor.com/jobs`;
    case 'workable':
      return `https://apply.workable.com/${boardId}/`;
    // A saved search on an aggregator: its API link, as the form builds it
    case 'remotive':
      return `https://remotive.com/api/remote-jobs?${boardId}`;
    case 'jobicy':
      return `https://jobicy.com/api/jobs?${boardId}`;
    case 'remoteok':
      return `https://remoteok.com/api?${boardId}`;
    case 'careers_page':
      return `https://${boardId}`;
    case 'workable_search':
      return `https://jobs.workable.com/api/v1/jobs?${boardId}`;
    case 'djinni':
      return `https://djinni.co/jobs/?${boardId}`;
    case 'arbeitnow':
      return `https://www.arbeitnow.com/api/job-board-api?${boardId}`;
    case 'weworkremotely': {
      const params = new URLSearchParams(boardId);
      const category = params.get('category') ?? '';
      params.delete('category');
      const rest = params.toString();
      return `https://weworkremotely.com/categories/${category}.rss${rest ? `?${rest}` : ''}`;
    }
  }
}

export type FoundBoard = BoardLink & {
  // How it was found: a board named like the company, or a link on its page
  foundBy: 'name' | 'page';
};

// Finds the job board of a company from its name ("Linear", "Eleven Labs")
// or its site ("n8n.io", "https://www.notion.com/careers"), when no board
// link was pasted:
// 1. guess board IDs from the name and ask each company board system
//    (cheap API calls; most companies use their name as the ID). A name on
//    two systems (an old, empty board) goes to the one with more jobs;
// 2. for a site, read its page (and /careers) for a link to a board. Pages
//    built by JavaScript have none in their HTML: then nothing is found.
@Injectable()
export class BoardFinder {
  constructor(private readonly adapters: AdapterRegistry) {}

  async find(input: string): Promise<FoundBoard | null> {
    const text = input.trim();
    const site = siteUrl(text);
    const byName = await this.byName(guesses(text, site));
    // A pasted careers page that lists jobs of its own, while no board
    // system has them (AllStarsIT: an empty Workable board): the page
    // itself is the source
    if (site && site.pathname.length > 1 && !(byName?.jobCount ?? 0)) {
      const page = await this.careersPage(site);
      if (page) return { ...page, foundBy: 'page' };
    }
    if (byName) return { ...byName.board, foundBy: 'name' };
    if (!site) return null;
    const onPage = await this.onPage(site);
    return onPage ? { ...onPage, foundBy: 'page' } : null;
  }

  // A careers page with links to at least MIN_JOB_LINKS jobs on its own
  // site, as a careers_page source: host and path, no scheme or query
  private async careersPage(site: URL): Promise<BoardLink | null> {
    const html = await this.readPage(site.href);
    if (jobLinks(html, site.href).length < MIN_JOB_LINKS) return null;
    return {
      provider: 'careers_page',
      boardId:
        `${site.hostname}${site.pathname.replace(/\/$/, '')}`.toLowerCase(),
    };
  }

  private async byName(
    ids: string[],
  ): Promise<{ board: BoardLink; jobCount: number } | null> {
    for (const boardId of ids) {
      const hits = await Promise.all(
        PROVIDERS.map(async (provider) => {
          const adapter = this.adapters.get(provider);
          // A board that doesn't answer is no hit; the next guess may be
          const board = await adapter?.getBoard(boardId).catch(() => null);
          return board ? { provider, boardId, jobCount: board.jobCount } : null;
        }),
      );
      const best = hits
        .filter((h) => h !== null)
        .sort((a, b) => b.jobCount - a.jobCount)[0];
      if (best) {
        return {
          board: { provider: best.provider, boardId: best.boardId },
          jobCount: best.jobCount,
        };
      }
    }
    return null;
  }

  private async onPage(site: URL): Promise<BoardLink | null> {
    const pages = [site.href];
    if (site.pathname === '/') pages.push(new URL('/careers', site).href);
    for (const page of pages) {
      const board = mostLinked(await this.readPage(page));
      if (board) return board;
    }
    return null;
  }

  // Resolves a host name and says whether every address it gives is public.
  // A property so tests can answer without a DNS lookup.
  isPublicHost = isPublicHost;

  // A page's HTML, up to PAGE_BYTES; empty if it doesn't answer or isn't a
  // public page (readPublicPage)
  private readPage(url: string): Promise<string> {
    return readPublicPage(url, this.isPublicHost);
  }
}

// A public page's HTML, up to PAGE_BYTES; empty if it doesn't answer or
// isn't a public page. Redirects are followed by hand, up to MAX_REDIRECTS,
// and each hop is checked like the first: a public site could otherwise
// send the server to 169.254.169.254 or localhost. Shared with the careers
// page adapter, which reads a company's own job pages
export async function readPublicPage(
  url: string,
  isPublic: (host: string) => Promise<boolean> = isPublicHost,
): Promise<string> {
  let next = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = siteUrl(next);
    if (!target || !(await isPublic(target.hostname))) return '';
    let res: Response;
    try {
      res = await fetch(target, {
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        redirect: 'manual',
        // The address is checked again when the connection opens: a name
        // that resolved to a public address a moment ago can't swap in a
        // private one now (DNS rebinding)
        dispatcher: publicOnly,
      } as RequestInit);
    } catch {
      return '';
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      next = new URL(location, target).href;
      continue;
    }
    return res.ok ? readBody(res) : '';
  }
  return '';
}

// "n8n.io", "www.notion.com/careers", "https://stripe.com": a site. A line
// with spaces, or with no dot, is a name. Only public names: the server
// fetches this page, so an IP address or a local name (localhost,
// 169.254.169.254, the database's port) is never one (SSRF).
export function siteUrl(text: string): URL | null {
  if (/\s/.test(text) || !text.includes('.')) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.toLowerCase();
    const publicName =
      /\.[a-z]{2,}$/.test(host) &&
      !/^[\d.]+$/.test(host) &&
      !host.endsWith('.localhost') &&
      !host.endsWith('.local') &&
      !host.endsWith('.internal') &&
      url.port === '';
    return publicName ? url : null;
  } catch {
    return null;
  }
}

// Board IDs to try, most likely first. From a name: joined ("elevenlabs")
// and hyphenated ("eleven-labs"). From a site: its name ("notion" from
// www.notion.com) and the whole domain, as Ashby boards sometimes are
// ("mistral.ai").
export function guesses(text: string, site: URL | null): string[] {
  const words = site
    ? [site.hostname.replace(/^www\./i, '').split('.')[0]]
    : text
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\b(inc|llc|ltd|gmbh|ag|sa|bv|corp)\b\.?/g, '')
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
  const ids = [words.join(''), words.join('-')];
  if (site) ids.push(site.hostname.replace(/^www\./i, '').toLowerCase());
  return [...new Set(ids)].filter(Boolean).slice(0, MAX_GUESSES);
}

// The board a page links to most (a careers page links its board once per
// job), as a board link the rest of the check understands
export function mostLinked(html: string): BoardLink | null {
  const counts = new Map<string, { board: BoardLink; n: number }>();
  const links = html.match(
    /https?:\/\/(?:job-boards\.greenhouse\.io|boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|apply\.workable\.com|[a-z0-9-]+\.jobs\.personio\.(?:de|com)|[a-z0-9-]+\.teamtailor\.com)\/[^\s"'<>)]*/gi,
  );
  for (const link of links ?? []) {
    const board = parseBoardLink(link);
    if (!board) continue;
    const key = `${board.provider}:${board.boardId}`;
    const seen = counts.get(key);
    counts.set(key, { board, n: (seen?.n ?? 0) + 1 });
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  return best?.board ?? null;
}

// The body as text, up to PAGE_BYTES
async function readBody(res: Response): Promise<string> {
  if (!res.body) return '';
  try {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let html = '';
    while (html.length < PAGE_BYTES) {
      const { done, value } = await reader.read();
      if (value) html += value;
      if (done) break;
    }
    await reader.cancel().catch(() => undefined);
    return html;
  } catch {
    return '';
  }
}

// Every address a host name resolves to is public: not loopback, private,
// link-local (cloud metadata), carrier NAT or multicast. A name that doesn't
// resolve is not fetched either.
export async function isPublicHost(host: string): Promise<boolean> {
  try {
    const addresses = await lookup(host, { all: true });
    return (
      addresses.length > 0 && addresses.every((a) => isPublicAddress(a.address))
    );
  } catch {
    return false;
  }
}

// IPv4 ranges that are not the public internet (RFC 6890 and friends):
// this network, private, carrier NAT, loopback, link-local (cloud metadata),
// IETF protocol, documentation, benchmarking, multicast and reserved
const NON_PUBLIC_V4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  NON_PUBLIC_V4.addSubnet(net, prefix, 'ipv4');
}

// IPv6 is allowed, not denied: only global unicast (2000::/3), minus the
// ranges that carry an IPv4 address or are not routed (Teredo, 6to4,
// documentation). Everything else (loopback, unique local, link-local,
// IPv4-mapped in any spelling, NAT64 64:ff9b::/96) falls outside 2000::/3.
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');
const NON_PUBLIC_V6 = new BlockList();
NON_PUBLIC_V6.addSubnet('2001::', 32, 'ipv6');
NON_PUBLIC_V6.addSubnet('2001:db8::', 32, 'ipv6');
NON_PUBLIC_V6.addSubnet('2002::', 16, 'ipv6');

export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !NON_PUBLIC_V4.check(address, 'ipv4');
    case 6:
      return (
        GLOBAL_V6.check(address, 'ipv6') &&
        !NON_PUBLIC_V6.check(address, 'ipv6')
      );
    default:
      return false;
  }
}

// Opens connections only to public addresses: every address the name
// resolves to at connect time must be public
export const publicLookup: LookupFunction = (host, options, callback) => {
  lookupCb(
    host,
    { ...options, all: true },
    (err, addresses: LookupAddress[]) => {
      if (err) return callback(err, '', 0);
      if (
        !addresses.length ||
        !addresses.every((a) => isPublicAddress(a.address))
      ) {
        return callback(
          Object.assign(new Error(`${host} resolves to a non-public address`), {
            code: 'ENOTFOUND',
          }),
          '',
          0,
        );
      }
      if (options.all)
        return (callback as unknown as (e: null, a: LookupAddress[]) => void)(
          null,
          addresses,
        );
      callback(null, addresses[0].address, addresses[0].family);
    },
  );
};

const publicOnly = new Agent({ connect: { lookup: publicLookup } });
