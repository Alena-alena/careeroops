// Job aggregators the radar knows of. Seven are read, each by an adapter of
// its own; any other needs one first, so it goes on the wishlist, which
// decides which comes next (docs/decisions/004-himalayas.md).
export type KnownAggregator = {
  name: string;
  // A pasted link to this host is recognised as this aggregator
  host: string;
  // What its feed is, in a few words
  note: string;
  // Read by an adapter: a link to it is added as a search, not wished for
  supported?: true;
  // Read once and dropped: why it is not added again
  retired?: string;
};

// The ones the radar reads, by the site a pasted page link points to: such
// a link (a job or a listing page) is no search, so the check says to add
// one in Searches on job sites
const SUPPORTED_SITES: KnownAggregator[] = [
  ['Himalayas', 'himalayas.app'],
  ['Remotive', 'remotive.com'],
  ['Jobicy', 'jobicy.com'],
  ['Remote OK', 'remoteok.com'],
  ['Remote OK', 'remoteok.io'],
  ['Arbeitnow', 'arbeitnow.com'],
  ['Workable', 'jobs.workable.com'],
  ['Djinni', 'djinni.co'],
].map(([name, host]) => ({
  name,
  host,
  note: 'Read by the radar',
  supported: true,
}));

export const SUPPORTED_AGGREGATORS = [
  'Himalayas',
  'Remotive',
  'Jobicy',
  'Remote OK',
  'Arbeitnow',
  'Workable',
  'Djinni',
] as const;

// Known ones without an adapter yet: the wishlist. The five that were here
// got one on 2026-12-01; new names come from requests. Checked by hand then.
// Read for a while and dropped: a link to them is refused, with the reason
const RETIRED: KnownAggregator[] = [
  {
    name: 'We Work Remotely',
    host: 'weworkremotely.com',
    note: 'Dropped on 3 Dec 2026',
    retired:
      'its Apply button asks for a We Work Remotely account and hides the company’s own link. Add the company’s own job board instead',
  },
];

export const KNOWN_AGGREGATORS: KnownAggregator[] = [
  {
    name: 'Working Nomads',
    host: 'workingnomads.com',
    note: 'Public JSON API, the latest few dozen remote jobs, no search',
  },
];

// The known aggregator a pasted link points to, if any
export function knownAggregatorOf(link: string): KnownAggregator | null {
  let host: string;
  try {
    const text = link.trim();
    host = new URL(
      /^https?:\/\//i.test(text) ? text : `https://${text}`,
    ).hostname
      .toLowerCase()
      .replace(/^www\./, '');
  } catch {
    return null;
  }
  return (
    [...SUPPORTED_SITES, ...RETIRED, ...KNOWN_AGGREGATORS].find(
      (a) => host === a.host || host.endsWith(`.${a.host}`),
    ) ?? null
  );
}
