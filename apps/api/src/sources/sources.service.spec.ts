import { BadGatewayException, Logger } from '@nestjs/common';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import {
  BoardUnavailableError,
  type SourceAdapter,
} from './adapters/source-adapter.js';
import type { SourcesRepository } from './sources.repository.js';
import { SourcesService } from './sources.service.js';

describe('SourcesService.check', () => {
  const findIdByBoard = vi.fn<SourcesRepository['findIdByBoard']>();
  const getBoard = vi.fn<SourceAdapter['getBoard']>();
  const service = new SourcesService(
    { findIdByBoard } as unknown as SourcesRepository,
    new AdapterRegistry([
      { provider: 'greenhouse', getBoard, fetchJobs: vi.fn() },
    ]),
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
});
