import { AdapterRegistry } from './adapters/adapter-registry.js';
import { AshbyAdapter } from './adapters/ashby.adapter.js';
import { GreenhouseAdapter } from './adapters/greenhouse.adapter.js';
import { LeverAdapter } from './adapters/lever.adapter.js';
import { BoardFinder, publicLookup } from './board-finder.js';

// Finds boards of real companies, so it runs only on request:
// LIVE_API=1 pnpm --filter @careeroops/api test board-finder.live
describe.skipIf(!process.env.LIVE_API)(
  'BoardFinder against real boards',
  () => {
    const finder = new BoardFinder(
      new AdapterRegistry([
        new GreenhouseAdapter(),
        new LeverAdapter(),
        new AshbyAdapter(),
      ]),
    );

    it.each([
      ['Linear', 'ashby', 'linear', 'name'],
      ['Figma', 'greenhouse', 'figma', 'name'],
      ['https://www.notion.com/careers', 'ashby', 'notion', 'name'],
    ])(
      '%s → %s/%s by %s',
      async (input, provider, boardId, foundBy) => {
        await expect(finder.find(input)).resolves.toEqual({
          provider,
          boardId,
          foundBy,
        });
      },
      30_000,
    );

    // readPage is private; reached here to test the connection itself
    const readPage = (f: BoardFinder, url: string) =>
      (f as unknown as { readPage(u: string): Promise<string> }).readPage(url);

    it('reads a public careers page through the checked connection', async () => {
      expect(await readPage(finder, 'https://n8n.io/careers/')).toMatch(
        /jobs\.ashbyhq\.com\/n8n/,
      );
    }, 30_000);

    it('refuses a public name that resolves to this machine, even past the first check', async () => {
      // localtest.me resolves to 127.0.0.1. With the name check switched
      // off, as if DNS had answered a public address a moment before, the
      // connection itself still refuses (DNS rebinding)
      const fooled = new BoardFinder(new AdapterRegistry([]));
      fooled.isPublicHost = () => Promise.resolve(true);
      expect(await readPage(fooled, 'https://localtest.me/')).toBe('');
      // And it is the address check that refuses, not a closed port
      const refused = await new Promise<Error | null>((resolve) =>
        publicLookup('localtest.me', {}, (err) => resolve(err)),
      );
      expect(refused?.message).toMatch(/non-public address/);
      const allowed = await new Promise<Error | null>((resolve) =>
        publicLookup('n8n.io', {}, (err) => resolve(err)),
      );
      expect(allowed).toBeNull();
    }, 30_000);
  },
);
