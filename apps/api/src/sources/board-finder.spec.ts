import { AdapterRegistry } from './adapters/adapter-registry.js';
import type { SourceAdapter } from './adapters/source-adapter.js';
import {
  BoardFinder,
  boardUrl,
  guesses,
  isPublicAddress,
  mostLinked,
  siteUrl,
} from './board-finder.js';

describe('BoardFinder', () => {
  describe('guesses', () => {
    it.each([
      ['Linear', ['linear']],
      ['Eleven Labs', ['elevenlabs', 'eleven-labs']],
      ['Acme, Inc.', ['acme']],
      ['Żabka', ['zabka']],
    ])('%s → %j', (name, ids) => {
      expect(guesses(name, null)).toEqual(ids);
    });

    it('takes a site by its name and its whole domain', () => {
      expect(guesses('www.mistral.ai', siteUrl('www.mistral.ai'))).toEqual([
        'mistral',
        'mistral.ai',
      ]);
    });
  });

  describe('siteUrl', () => {
    it.each(['n8n.io', 'https://www.notion.com/careers', 'stripe.com/jobs'])(
      'reads %s as a site',
      (text) => {
        expect(siteUrl(text)).not.toBeNull();
      },
    );

    it.each([
      ['a name', 'Eleven Labs'],
      ['a name with no dot', 'linear'],
      // The server fetches the page: no address of its own network (SSRF)
      ['an IP address', 'http://169.254.169.254/latest'],
      ['localhost', 'http://localhost:5432'],
      ['a local name', 'db.internal'],
      ['a port', 'example.com:8080'],
    ])('does not read %s as a site', (_, text) => {
      expect(siteUrl(text)).toBeNull();
    });
  });

  it('finds the board a careers page links to most', () => {
    const html = `
      <a href="https://jobs.ashbyhq.com/notion/1">a</a>
      <a href="https://jobs.ashbyhq.com/notion/2">b</a>
      <a href="https://jobs.lever.co/partner">c</a>`;
    expect(mostLinked(html)).toEqual({ provider: 'ashby', boardId: 'notion' });
    expect(mostLinked('<p>no jobs here</p>')).toBeNull();
  });

  it('finds a Personio, Teamtailor or Workable board a page links to', () => {
    expect(
      mostLinked('<a href="https://acme.jobs.personio.de/job/1">x</a>'),
    ).toEqual({ provider: 'personio', boardId: 'acme' });
    expect(
      mostLinked('<a href="https://acme.teamtailor.com/jobs">x</a>'),
    ).toEqual({ provider: 'teamtailor', boardId: 'acme' });
    expect(
      mostLinked('<iframe src="https://apply.workable.com/acme/"></iframe>'),
    ).toEqual({ provider: 'workable', boardId: 'acme' });
  });

  it('builds the public link of a board', () => {
    expect(boardUrl({ provider: 'ashby', boardId: 'linear' })).toBe(
      'https://jobs.ashbyhq.com/linear',
    );
    expect(boardUrl({ provider: 'personio', boardId: 'acme' })).toBe(
      'https://acme.jobs.personio.de',
    );
    expect(boardUrl({ provider: 'teamtailor', boardId: 'acme' })).toBe(
      'https://acme.teamtailor.com/jobs',
    );
    expect(boardUrl({ provider: 'workable', boardId: 'acme' })).toBe(
      'https://apply.workable.com/acme/',
    );
  });

  describe('find', () => {
    const boards: Record<string, Record<string, number>> = {};
    const adapter = (provider: SourceAdapter['provider']): SourceAdapter => ({
      provider,
      getBoard: (id) =>
        Promise.resolve(
          boards[provider]?.[id] !== undefined
            ? { name: id, jobCount: boards[provider][id] }
            : null,
        ),
      fetchJobs: vi.fn(),
    });
    const finder = new BoardFinder(
      new AdapterRegistry([
        adapter('greenhouse'),
        adapter('lever'),
        adapter('ashby'),
        adapter('personio'),
        adapter('teamtailor'),
        adapter('workable'),
      ]),
    );
    const fetch = vi.fn<typeof globalThis.fetch>();
    // No DNS in a unit test: every name counts as public here
    finder.isPublicHost = () => Promise.resolve(true);

    beforeEach(() => {
      for (const key of Object.keys(boards)) delete boards[key];
      vi.stubGlobal('fetch', fetch);
    });
    afterEach(() => {
      fetch.mockReset();
      vi.unstubAllGlobals();
    });

    it('finds a board by the company name, without reading any page', async () => {
      boards.ashby = { linear: 40 };
      await expect(finder.find('Linear')).resolves.toEqual({
        provider: 'ashby',
        boardId: 'linear',
        foundBy: 'name',
      });
      expect(fetch).not.toHaveBeenCalled();
    });

    it('finds a company on Personio by its name', async () => {
      boards.personio = { 'acme-robotics': 12 };
      await expect(finder.find('Acme Robotics GmbH')).resolves.toEqual({
        provider: 'personio',
        boardId: 'acme-robotics',
        foundBy: 'name',
      });
    });

    it('picks the board with more jobs when the name is on two systems', async () => {
      // An old, empty board on one, the real one on the other
      boards.greenhouse = { vercel: 0 };
      boards.ashby = { vercel: 120 };
      await expect(finder.find('Vercel')).resolves.toMatchObject({
        provider: 'ashby',
      });
    });

    it('reads the site’s careers page when no board has its name', async () => {
      fetch
        // The home page has no board links, /careers does
        .mockResolvedValueOnce(new Response('<html>Welcome</html>'))
        .mockResolvedValueOnce(
          new Response('<a href="https://jobs.ashbyhq.com/n8n/abc">Job</a>'),
        );
      await expect(finder.find('n8n.io')).resolves.toEqual({
        provider: 'ashby',
        boardId: 'n8n',
        foundBy: 'page',
      });
      expect(fetch.mock.calls.map(([url]) => (url as URL).href)).toEqual([
        'https://n8n.io/',
        'https://n8n.io/careers',
      ]);
    });

    it('takes a careers page listing its own jobs over an empty board', async () => {
      // AllStarsIT: a Workable board with no jobs, a page with three
      boards.workable = { allstarsit: 0 };
      const links = ['a-poland-remote-x1', 'b-x2', 'c-x3']
        .map((s) => `<a href="/job-posts/${s}">Job</a>`)
        .join('');
      fetch.mockResolvedValue(new Response(`<html>${links}</html>`));
      await expect(
        finder.find('https://www.allstarsit.com/careers/jobs/'),
      ).resolves.toEqual({
        provider: 'careers_page',
        boardId: 'www.allstarsit.com/careers/jobs',
        foundBy: 'page',
      });
    });

    it('keeps a board with jobs over the careers page', async () => {
      boards.ashby = { acme: 12 };
      await expect(finder.find('https://acme.com/careers')).resolves.toEqual({
        provider: 'ashby',
        boardId: 'acme',
        foundBy: 'name',
      });
      expect(fetch).not.toHaveBeenCalled();
    });

    it('never follows a redirect to an address of its own network', async () => {
      fetch.mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data' },
        }),
      );
      await expect(finder.find('evil.example')).resolves.toBeNull();
      // The site and its /careers asked, the metadata address never
      expect(fetch.mock.calls.map(([url]) => (url as URL).href)).toEqual([
        'https://evil.example/',
        'https://evil.example/careers',
      ]);
    });

    it('finds nothing for a name with no board, and reads no page for it', async () => {
      await expect(finder.find('Revolut')).resolves.toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});

describe('isPublicAddress', () => {
  it.each([
    ['93.184.216.34', true],
    ['2606:4700::6810:84e5', true],
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.20.0.5', false],
    ['192.168.1.1', false],
    ['169.254.169.254', false],
    ['100.64.0.1', false],
    ['::1', false],
    ['fd00::1', false],
    ['::ffff:127.0.0.1', false],
    // IPv4 hidden in IPv6, in the spellings a resolver can return
    ['::ffff:7f00:1', false],
    ['64:ff9b::a9fe:a9fe', false],
    ['2002:a9fe:a9fe::1', false],
    ['2001:0:4136:e378:8000:63bf:3fff:fdd2', false],
    ['fe80::1', false],
    ['198.18.0.1', false],
    ['203.0.113.7', false],
    ['not an address', false],
  ])('%s → %s', (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});
