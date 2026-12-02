import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { ContactRepository } from './contact.repository.js';

describe('ContactRepository (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: ContactRepository;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new ContactRepository(db);
  });
  afterAll(() => pool.end());
  beforeEach(() => resetTestDb(db));

  it('is empty before the first save', async () => {
    expect(await repo.get()).toEqual({
      fullName: '',
      fullNames: [],
      email: '',
      emails: [],
      phone: '',
      location: '',
      links: [],
      updatedAt: null,
    });
  });

  it('saves the whole contact, and a second save replaces it', async () => {
    const first = await repo.save({
      fullName: 'Olena P.',
      fullNames: ['Olena P.', 'Alena P.'],
      email: 'olena@example.com',
      emails: ['olena@example.com', 'olena.work@example.com'],
      phone: '+48 600 000 000',
      location: 'Kraków, Poland',
      links: [{ label: 'GitHub', url: 'https://github.com/example' }],
    });
    expect(first.updatedAt).toBeInstanceOf(Date);
    await repo.save({ ...first, phone: '', links: [] });
    expect(await repo.get()).toMatchObject({
      fullName: 'Olena P.',
      emails: ['olena@example.com', 'olena.work@example.com'],
      phone: '',
      links: [],
    });
  });
});
