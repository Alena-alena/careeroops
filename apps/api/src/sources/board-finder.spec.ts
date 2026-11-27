import { AdapterRegistry } from './adapters/adapter-registry.js';
import type { SourceAdapter } from './adapters/source-adapter.js';
import {
  BoardFinder,
  boardUrl,
  guesses,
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

  it('builds the public link of a board', () => {
    expect(boardUrl({ provider: 'ashby', boardId: 'linear' })).toBe(
      'https://jobs.ashbyhq.com/linear',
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
      ]),
    );
    const fetch = vi.fn<typeof globalThis.fetch>();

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
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        'https://n8n.io/',
        'https://n8n.io/careers',
      ]);
    });

    it('finds nothing for a name with no board, and reads no page for it', async () => {
      await expect(finder.find('Revolut')).resolves.toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});
