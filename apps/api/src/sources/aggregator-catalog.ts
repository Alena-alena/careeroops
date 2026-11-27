// Job aggregators the radar knows of. One is read (Himalayas, an adapter);
// the others need an adapter of their own first, "about half a day of work"
// each, so they go on the wishlist, which decides which comes next.
// Checked by hand on 2026-11-27 (docs/decisions/004-himalayas.md).
export type KnownAggregator = {
  name: string;
  // A pasted link to this host is recognised as this aggregator
  host: string;
  // What its feed is, in a few words
  note: string;
};

export const SUPPORTED_AGGREGATORS = ['Himalayas'] as const;

export const KNOWN_AGGREGATORS: KnownAggregator[] = [
  {
    name: 'Remotive',
    host: 'remotive.com',
    note: 'Public JSON API, but only 17 jobs and no working category filter',
  },
  {
    name: 'Jobicy',
    host: 'jobicy.com',
    note: 'Public JSON API, by industry and region (Europe)',
  },
  {
    name: 'Remote OK',
    host: 'remoteok.com',
    note: 'Public JSON API, the latest 100 jobs, no search',
  },
  {
    name: 'Arbeitnow',
    host: 'arbeitnow.com',
    note: 'Public JSON API, Germany-focused, few remote jobs',
  },
  {
    name: 'We Work Remotely',
    host: 'weworkremotely.com',
    note: 'RSS feeds by category',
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
    KNOWN_AGGREGATORS.find(
      (a) => host === a.host || host.endsWith(`.${a.host}`),
    ) ?? null
  );
}
