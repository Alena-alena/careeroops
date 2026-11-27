import { AdapterRegistry } from './adapters/adapter-registry.js';
import { AshbyAdapter } from './adapters/ashby.adapter.js';
import { GreenhouseAdapter } from './adapters/greenhouse.adapter.js';
import { LeverAdapter } from './adapters/lever.adapter.js';
import { BoardFinder } from './board-finder.js';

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
  },
);
