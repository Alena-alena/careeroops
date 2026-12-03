import type { FitService } from '../ai/fit.service.js';
import { NotFoundException } from '@nestjs/common';
import { decodeCursor } from './feed.js';
import type { JobListItem, FeedRepository } from './feed.repository.js';
import { JobsService } from './jobs.service.js';

const job = (
  id: number,
): JobListItem & { cursorAt: string; fitKey: number } => ({
  cursorAt: `2026-11-${10 + id}T00:00:00.000001Z`,
  fitKey: 150 + id,
  id,
  title: `Job ${id}`,
  company: { id: 1, name: 'Acme' },
  locationRaw: null,
  applyUrl: 'https://example.com',
  provider: 'greenhouse',
  applicants: null,
  postedAt: null,
  firstSeenAt: new Date(`2026-11-${10 + id}T00:00:00Z`),
  closedAt: null,
  isNew: false,
  application: null,
  match: null,
  fit: null,
});

describe('JobsService', () => {
  const feed = vi.fn<FeedRepository['feed']>();
  const exists = vi.fn<FeedRepository['exists']>();
  const saveApplication = vi.fn<FeedRepository['saveApplication']>();
  const service = new JobsService(
    {
      feed,
      exists,
      saveApplication,
    } as unknown as FeedRepository,
    {} as FitService,
  );
  const query = {
    q: undefined,
    new: false,
    closed: 'hide' as const,
    notInterested: 'show' as const,
    setAside: 'show' as const,
    sort: 'new' as const,
    limit: 2,
  };

  beforeEach(() => vi.resetAllMocks());

  it('asks for one row more and gives a cursor at the last returned row', async () => {
    feed.mockResolvedValue([job(3), job(2), job(1)]);

    const page = await service.feed(query);

    expect(feed).toHaveBeenCalledWith(expect.anything(), undefined, 3, 'new');
    expect(page.items.map((j) => j.id)).toEqual([3, 2]);
    expect(decodeCursor(page.nextCursor!)).toEqual({
      at: '2026-11-12T00:00:00.000001Z',
      id: 2,
    });
    // The cursor helper fields are not part of the answer
    expect(page.items[0]).not.toHaveProperty('cursorAt');
    expect(page.items[0]).not.toHaveProperty('fitKey');
  });

  it('puts the fit key in the cursor when sorted by fit', async () => {
    feed.mockResolvedValue([job(3), job(2), job(1)]);

    const page = await service.feed({ ...query, sort: 'fit' });

    expect(decodeCursor(page.nextCursor!, 'fit')).toEqual({
      at: '2026-11-12T00:00:00.000001Z',
      id: 2,
      fit: 152,
    });
    // A cursor of one order is no place in the other
    expect(() => decodeCursor(page.nextCursor!, 'new')).toThrow();
  });

  it('gives no cursor on the last page', async () => {
    feed.mockResolvedValue([job(1)]);
    expect((await service.feed(query)).nextCursor).toBeNull();
  });

  it('answers 404 for the status of a job that does not exist', async () => {
    exists.mockResolvedValue(false);
    await expect(
      service.saveApplication(9, { status: 'applied', note: null }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(saveApplication).not.toHaveBeenCalled();
  });

  it('answers 404 when the job is deleted between the check and the save', async () => {
    exists.mockResolvedValue(true);
    saveApplication.mockRejectedValue(
      Object.assign(new Error('insert failed'), { cause: { code: '23503' } }),
    );
    await expect(
      service.saveApplication(9, { status: 'applied', note: null }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
