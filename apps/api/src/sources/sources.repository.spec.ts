import type { Db } from '../db/db.module.js';
import {
  DuplicateSourceError,
  SourcesRepository,
} from './sources.repository.js';

// Drizzle wraps a driver error in its own and keeps the original as `cause`
const driverError = (code: string) =>
  Object.assign(new Error('Failed query: insert into "sources" ...'), {
    cause: Object.assign(new Error('duplicate key value'), { code }),
  });

describe('SourcesRepository.create', () => {
  const transaction = vi.fn();
  const repository = new SourcesRepository({ transaction } as unknown as Db);
  const board = { provider: 'greenhouse', boardId: 'netlify' } as const;

  afterEach(() => transaction.mockReset());

  it('turns a unique violation (23505) into DuplicateSourceError', async () => {
    transaction.mockRejectedValue(driverError('23505'));

    await expect(repository.create(board, 'Netlify')).rejects.toBeInstanceOf(
      DuplicateSourceError,
    );
  });

  it('rethrows any other database error as it is', async () => {
    const error = driverError('23503');
    transaction.mockRejectedValue(error);

    await expect(repository.create(board, 'Netlify')).rejects.toBe(error);
  });
});
