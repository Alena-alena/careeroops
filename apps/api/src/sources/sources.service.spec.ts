import { BadGatewayException, Logger } from '@nestjs/common';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import {
  BoardUnavailableError,
  type SourceAdapter,
} from './adapters/source-adapter.js';
import type { SourcesRepository } from './sources.repository.js';
import type { AggregatorWishesRepository } from './aggregator-wishes.repository.js';
import type { BoardFinder } from './board-finder.js';
import type { MissesRepository } from './misses.repository.js';
import { SourcesService } from './sources.service.js';

// Remembering lines a check couldn't add is the repository's job (DB test)
const misses = {
  record: vi.fn(),
  clear: vi.fn(),
} as unknown as MissesRepository;

describe('SourcesService.check', () => {
  const findIdByBoard = vi.fn<SourcesRepository['findIdByBoard']>();
  const getBoard = vi.fn<SourceAdapter['getBoard']>();
  const service = new SourcesService(
    { findIdByBoard } as unknown as SourcesRepository,
    new AdapterRegistry([
      { provider: 'greenhouse', getBoard, fetchJobs: vi.fn() },
    ]),
    // Names and sites find no board here: no requests leave the test
    { find: vi.fn().mockResolvedValue(null) } as unknown as BoardFinder,
    { add: vi.fn() } as unknown as AggregatorWishesRepository,
    misses,
  );
  const link = 'https://job-boards.greenhouse.io/netlify';
  const board = { provider: 'greenhouse', boardId: 'netlify' } as const;

  beforeEach(() => {
    findIdByBoard.mockReset().mockResolvedValue(null);
    getBoard.mockReset();
  });

  it('answers found with the company name and job count', async () => {
    getBoard.mockResolvedValue({ name: 'Netlify', jobCount: 5 });

    await expect(service.check(link)).resolves.toEqual({
      status: 'found',
      ...board,
      companyName: 'Netlify',
      jobCount: 5,
    });
  });

  it('answers duplicate without calling Greenhouse', async () => {
    findIdByBoard.mockResolvedValue(7);

    await expect(service.check(link)).resolves.toEqual({
      status: 'duplicate',
      ...board,
      sourceId: 7,
    });
    expect(getBoard).not.toHaveBeenCalled();
  });

  it('answers not_found when the board does not exist', async () => {
    getBoard.mockResolvedValue(null);

    await expect(service.check(link)).resolves.toEqual({
      status: 'not_found',
      ...board,
    });
  });

  it('answers unsupported for a link that is not a board', async () => {
    await expect(service.check('https://stripe.com/jobs')).resolves.toEqual({
      status: 'unsupported',
      provider: null,
      boardId: null,
    });
    expect(findIdByBoard).not.toHaveBeenCalled();
  });

  it('answers unsupported for a board on a provider with no adapter yet', async () => {
    await expect(
      service.check('https://jobs.ashbyhq.com/resend'),
    ).resolves.toEqual({
      status: 'unsupported',
      provider: 'ashby',
      boardId: 'resend',
    });
  });

  it('turns a board that does not answer into 502 and logs why', async () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    getBoard.mockRejectedValue(
      new BoardUnavailableError('Greenhouse answered 503'),
    );

    await expect(service.check(link)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(warn).toHaveBeenCalledWith(
      'Check of netlify failed: Greenhouse answered 503',
    );
    warn.mockRestore();
  });

  describe('checkBatch', () => {
    it('answers each line as the single check would, in order', async () => {
      getBoard.mockImplementation(async (id) =>
        id === 'netlify' ? { name: 'Netlify', jobCount: 5 } : null,
      );

      await expect(
        service.checkBatch([
          link,
          'https://stripe.com/jobs',
          'boards.greenhouse.io/nope',
        ]),
      ).resolves.toEqual([
        {
          link,
          status: 'found',
          ...board,
          companyName: 'Netlify',
          jobCount: 5,
        },
        {
          link: 'https://stripe.com/jobs',
          status: 'unsupported',
          provider: null,
          boardId: null,
        },
        {
          link: 'boards.greenhouse.io/nope',
          status: 'not_found',
          provider: 'greenhouse',
          boardId: 'nope',
        },
      ]);
    });

    it('marks a second link to the same board as a repeat and checks it once', async () => {
      getBoard.mockResolvedValue({ name: 'Netlify', jobCount: 5 });
      // Another spelling of the same board: job page, other host, capitals
      const again = 'https://boards.greenhouse.io/Netlify/jobs/123';

      const items = await service.checkBatch([link, again]);

      expect(items[1]).toEqual({ link: again, status: 'repeat', sameAs: 0 });
      expect(getBoard).toHaveBeenCalledTimes(1);
    });

    it('keeps the rest of the list when one board does not answer', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      getBoard
        .mockRejectedValueOnce(new BoardUnavailableError('timeout'))
        .mockResolvedValueOnce({ name: 'Stripe', jobCount: 9 });

      const items = await service.checkBatch([
        link,
        'https://boards.greenhouse.io/stripe',
      ]);

      expect(items.map((i) => i.status)).toEqual(['unavailable', 'found']);
      vi.restoreAllMocks();
    });
  });
});

describe('SourcesService.check by a company name', () => {
  const getBoard = vi.fn<SourceAdapter['getBoard']>();
  const find = vi.fn<BoardFinder['find']>();
  const service = new SourcesService(
    {
      findIdByBoard: vi.fn().mockResolvedValue(null),
    } as unknown as SourcesRepository,
    new AdapterRegistry([{ provider: 'ashby', getBoard, fetchJobs: vi.fn() }]),
    { find } as unknown as BoardFinder,
    { add: vi.fn() } as unknown as AggregatorWishesRepository,
    misses,
  );

  it('checks the board found for the name and says how it was found', async () => {
    find.mockResolvedValue({
      provider: 'ashby',
      boardId: 'linear',
      foundBy: 'name',
    });
    getBoard.mockResolvedValue({ name: 'Linear', jobCount: 40 });

    await expect(service.check('Linear')).resolves.toEqual({
      status: 'found',
      provider: 'ashby',
      boardId: 'linear',
      companyName: 'Linear',
      jobCount: 40,
      foundBy: 'name',
      // What the form adds: the board's own link, not the name
      boardUrl: 'https://jobs.ashbyhq.com/linear',
    });
  });

  it('answers unsupported when no board is found for the name', async () => {
    find.mockResolvedValue(null);
    await expect(service.check('Revolut')).resolves.toEqual({
      status: 'unsupported',
      provider: null,
      boardId: null,
    });
  });
});

describe('SourcesService.check of a known aggregator', () => {
  const add = vi.fn();
  const find = vi.fn();
  const service = new SourcesService(
    { findIdByBoard: vi.fn() } as unknown as SourcesRepository,
    new AdapterRegistry([]),
    { find } as unknown as BoardFinder,
    { add } as unknown as AggregatorWishesRepository,
    misses,
  );

  it('says a page of a job site it reads is added as a search', async () => {
    await expect(
      service.check('https://remoteok.com/remote-dev-jobs'),
    ).resolves.toEqual({
      status: 'aggregator',
      name: 'Remote OK',
      supported: true,
    });
    // Nothing to wish for, no board to look for
    expect(add).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });
});
