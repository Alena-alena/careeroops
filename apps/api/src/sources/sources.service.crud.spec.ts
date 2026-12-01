import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import type { SourceAdapter } from './adapters/source-adapter.js';
import {
  DuplicateSourceError,
  type SourcesRepository,
  type SourceView,
} from './sources.repository.js';
import type { AggregatorWishesRepository } from './aggregator-wishes.repository.js';
import type { BoardFinder } from './board-finder.js';
import type { MissesRepository } from './misses.repository.js';
import { SourcesService } from './sources.service.js';

// Remembering lines a check couldn't add is the repository's job (DB test)
const misses = {
  record: vi.fn(),
  clear: vi.fn(),
} as unknown as MissesRepository;

describe('SourcesService: add, pause, delete', () => {
  const repository = {
    findIdByBoard: vi.fn<SourcesRepository['findIdByBoard']>(),
    create: vi.fn<SourcesRepository['create']>(),
    findById: vi.fn<SourcesRepository['findById']>(),
    setPaused: vi.fn<SourcesRepository['setPaused']>(),
    delete: vi.fn<SourcesRepository['delete']>(),
  };
  const getBoard = vi.fn<SourceAdapter['getBoard']>();
  const service = new SourcesService(
    repository as unknown as SourcesRepository,
    new AdapterRegistry([
      { provider: 'greenhouse', getBoard, fetchJobs: vi.fn() },
    ]),
    // Names and sites find no board here: no requests leave the test
    { find: vi.fn().mockResolvedValue(null) } as unknown as BoardFinder,
    { add: vi.fn() } as unknown as AggregatorWishesRepository,
    misses,
  );
  const link = 'https://job-boards.greenhouse.io/netlify';
  const view: SourceView = {
    id: 1,
    provider: 'greenhouse',
    boardId: 'netlify',
    paused: false,
    createdAt: new Date('2026-11-27T10:00:00Z'),
    openJobs: 0,
    newJobs: 0,
    totalJobs: 0,
    markedJobs: 0,
    failingDays: 0,
    company: { id: 1, name: 'Netlify' },
    lastRun: null,
  };

  beforeEach(() => {
    for (const fn of Object.values(repository)) fn.mockReset();
    getBoard.mockReset();
    repository.findIdByBoard.mockResolvedValue(null);
  });

  describe('add', () => {
    it('saves a found board under the company name from Greenhouse', async () => {
      getBoard.mockResolvedValue({ name: 'Netlify', jobCount: 5 });
      repository.create.mockResolvedValue(1);
      repository.findById.mockResolvedValue(view);

      await expect(service.add(link)).resolves.toEqual(view);
      expect(repository.create).toHaveBeenCalledWith(
        { provider: 'greenhouse', boardId: 'netlify' },
        'Netlify',
      );
    });

    it('answers 409 with the existing source for a duplicate', async () => {
      repository.findIdByBoard.mockResolvedValue(7);

      const err = await service.add(link).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).getResponse()).toMatchObject({
        sourceId: 7,
      });
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('answers 409 with the new source id when another request saved it first', async () => {
      getBoard.mockResolvedValue({ name: 'Netlify', jobCount: 5 });
      repository.create.mockRejectedValue(new DuplicateSourceError());
      // First lookup (the check) sees nothing, the one after the race sees it
      repository.findIdByBoard
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(8);

      const err = await service.add(link).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).getResponse()).toMatchObject({
        statusCode: 409,
        sourceId: 8,
      });
    });

    it.each([
      ['a board that does not exist', link, null],
      ['a link that is not a board', 'https://stripe.com/jobs', undefined],
      [
        'a provider with no adapter yet',
        'https://jobs.ashbyhq.com/resend',
        undefined,
      ],
    ])('answers 422 for %s and saves nothing', async (_, input, board) => {
      getBoard.mockResolvedValue(board ?? null);

      await expect(service.add(input)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(repository.create).not.toHaveBeenCalled();
    });
  });

  it('pauses a source and returns it', async () => {
    repository.setPaused.mockResolvedValue(true);
    repository.findById.mockResolvedValue({ ...view, paused: true });

    await expect(service.setPaused(1, true)).resolves.toMatchObject({
      paused: true,
    });
    expect(repository.setPaused).toHaveBeenCalledWith(1, true);
  });

  it('answers 404 when pausing a source that does not exist', async () => {
    repository.setPaused.mockResolvedValue(false);

    await expect(service.setPaused(99, true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('answers 404 when deleting a source that does not exist', async () => {
    repository.delete.mockResolvedValue(null);

    await expect(service.remove(99)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns how many jobs went and how many stayed', async () => {
    repository.delete.mockResolvedValue({ deletedJobs: 5, keptJobs: 1 });

    await expect(service.remove(1)).resolves.toEqual({
      deletedJobs: 5,
      keptJobs: 1,
    });
  });
});
