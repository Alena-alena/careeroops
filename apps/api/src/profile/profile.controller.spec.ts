import { ConflictException } from '@nestjs/common';
import type { ExtractionService } from '../ai/extraction.service.js';
import type { MatchingService } from '../matching/matching.service.js';
import { ProfileController } from './profile.controller.js';
import {
  type ProfileRepository,
  StaleProfileError,
} from './profile.repository.js';

const body = {
  version: 1,
  currency: 'EUR' as const,
  workModes: ['remote' as const],
  countries: ['Poland'],
  language: 'English',
  facts: [],
  skills: [],
  roles: [],
};

describe('ProfileController.save', () => {
  const save = vi.fn();
  const matching = { refresh: vi.fn(async () => undefined) };
  const extraction = { refresh: vi.fn(async () => null) };
  const controller = new ProfileController(
    { save } as unknown as ProfileRepository,
    matching as unknown as MatchingService,
    extraction as unknown as ExtractionService,
  );
  afterEach(() => vi.clearAllMocks());

  it('recounts the fit, then lets the model read the jobs it lets in', async () => {
    const order: string[] = [];
    matching.refresh.mockImplementation(async () => {
      order.push('fit');
    });
    extraction.refresh.mockImplementation(async () => {
      order.push('extract');
      return null;
    });
    save.mockResolvedValue({ version: 2 });

    await expect(controller.save(body)).resolves.toEqual({ version: 2 });
    expect(order).toEqual(['fit', 'extract']);
  });

  it('starts nothing when the save is refused', async () => {
    save.mockRejectedValue(new StaleProfileError());
    await expect(controller.save(body)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(matching.refresh).not.toHaveBeenCalled();
    expect(extraction.refresh).not.toHaveBeenCalled();
  });
});
