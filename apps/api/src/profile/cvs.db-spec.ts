import type { FitService } from '../ai/fit.service.js';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { InMemoryDisk } from '@nestjs/storage';
import type { Pool } from 'pg';
import { connectTestDb, resetTestDb } from '../../test/test-db.js';
import type { Db } from '../db/db.module.js';
import { applications, companies, jobs } from '../db/schema.js';
import { FeedRepository } from '../jobs/feed.repository.js';
import { JobsService } from '../jobs/jobs.service.js';
import { CvsRepository } from './cvs.repository.js';
import {
  cvFilename,
  CvsService,
  isPdf,
  type UploadedCv,
} from './cvs.service.js';

// The smallest bytes a PDF starts with; enough for the type check
const pdf = (text = 'my cv'): UploadedCv => {
  const buffer = Buffer.from(`%PDF-1.7\n${text}\n%%EOF`);
  return { originalname: 'cv-frontend-2026.pdf', buffer, size: buffer.length };
};

// My CV files: the row and the file on the disk, against a real database
describe('CVs (database)', () => {
  let db: Db;
  let pool: Pool;
  let repo: CvsRepository;
  let disk: InMemoryDisk;
  let cvs: CvsService;

  beforeAll(() => {
    ({ db, pool } = connectTestDb());
    repo = new CvsRepository(db);
  });
  afterAll(() => pool.end());
  // A job to mark applied
  const makeJob = async () => {
    const [{ id: companyId }] = await db
      .insert(companies)
      .values({ name: 'Northwind AI' })
      .returning({ id: companies.id });
    const [{ id }] = await db
      .insert(jobs)
      .values({
        companyId,
        externalId: '1',
        title: 'AI Engineer',
        applyUrl: 'https://board/1',
        contentHash: 'v1',
      })
      .returning({ id: jobs.id });
    return id;
  };

  beforeEach(async () => {
    await resetTestDb(db);
    disk = new InMemoryDisk();
    cvs = new CvsService(repo, disk);
  });

  it('keeps the file on the disk and lists it', async () => {
    const cv = await cvs.upload(pdf());
    expect(cv).toEqual(
      expect.objectContaining({
        filename: 'cv-frontend-2026.pdf',
        sentWith: 0,
      }),
    );
    const { storageKey } = await cvs.locate(cv.id);
    expect(storageKey).toMatch(/^cvs\/[0-9a-f-]{36}\.pdf$/);
    expect(await disk.getText(storageKey)).toContain('my cv');
    expect(await cvs.list()).toEqual([expect.objectContaining({ id: cv.id })]);
  });

  it('refuses a file that is not a PDF by its bytes, whatever its name', async () => {
    const fake = Buffer.from('<html>not a pdf</html>');
    await expect(
      cvs.upload({ originalname: 'cv.pdf', buffer: fake, size: fake.length }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(disk.keys()).toEqual([]);
  });

  it('refuses the same file twice, under any name', async () => {
    await cvs.upload(pdf());
    await expect(
      cvs.upload({ ...pdf(), originalname: 'copy.pdf' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await cvs.list()).toHaveLength(1);
    expect(disk.keys()).toHaveLength(1);
  });

  it('removes the file when the row is not written', async () => {
    const failing = new CvsService(
      Object.assign(Object.create(repo) as CvsRepository, {
        insert: () => Promise.reject(new Error('database went away')),
      }),
      disk,
    );
    await expect(failing.upload(pdf())).rejects.toThrow('database went away');
    expect(disk.keys()).toEqual([]);
  });

  it('removes the CV and its file; an application sent with it keeps its mark', async () => {
    const cv = await cvs.upload(pdf());
    const { storageKey } = await cvs.locate(cv.id);
    const jobId = await makeJob();
    const feed = new FeedRepository(db);
    await feed.saveApplication(jobId, {
      status: 'applied',
      note: null,
      cvId: cv.id,
    });
    expect((await cvs.list())[0].sentWith).toBe(1);

    await cvs.remove(cv.id);
    expect(await disk.exists(storageKey)).toBe(false);
    const [mark] = await db.select().from(applications);
    expect(mark).toEqual(
      expect.objectContaining({ status: 'applied', cvId: null }),
    );
  });

  it('keeps the CV of an application when a save leaves it out, and refuses one that is gone', async () => {
    const cv = await cvs.upload(pdf());
    const jobId = await makeJob();
    const feed = new FeedRepository(db);
    await feed.saveApplication(jobId, {
      status: 'applied',
      note: null,
      cvId: cv.id,
    });
    // A note saved later says nothing about the CV: it stays
    const after = await feed.saveApplication(jobId, {
      status: 'applied',
      note: 'Sent on Monday',
    });
    expect(after?.cvId).toBe(cv.id);
    // Cleared back to a note alone: no longer counted as sent
    await feed.saveApplication(jobId, { status: null, note: 'Sent on Monday' });
    expect((await cvs.list())[0].sentWith).toBe(0);

    const service = new JobsService(feed, {} as FitService);
    await expect(
      service.saveApplication(jobId, {
        status: 'applied',
        note: null,
        cvId: cv.id + 100,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['cv.pdf', 'cv.pdf'],
    // Multer's Latin-1 reading of a UTF-8 name, put back
    [Buffer.from('Résumé.pdf').toString('latin1'), 'Résumé.pdf'],
    ['C:\\Users\\me\\cv.pdf', 'cv.pdf'],
  ])('names the upload %s as %s', (original, name) => {
    expect(cvFilename(original)).toBe(name);
  });

  it.each([
    ['%PDF-1.7 at the start', '%PDF-1.7\n', true],
    ['a BOM and whitespace before it', '\uFEFF  \n%PDF-1.4\n', true],
    ['HTML named .pdf', '<html>%</html>', false],
  ])('reads %s as a PDF: %s', (_, start, expected) => {
    expect(isPdf(Buffer.from(`${start}rest of the file`))).toBe(expected);
  });
});
