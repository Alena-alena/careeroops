import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { detectContentType, StorageDisk } from '@nestjs/storage';
import { createHash, randomUUID } from 'node:crypto';
import { CvsRepository, type CvView } from './cvs.repository.js';

// The largest CV accepted: the prototype's limit. Multer stops reading past
// it and answers 413, so a bigger file never reaches memory whole.
export const MAX_CV_BYTES = 5 * 1024 * 1024;

const UNIQUE_VIOLATION = '23505';

export type UploadedCv = {
  originalname: string;
  buffer: Buffer;
  size: number;
};

// My CV files: the row in cv_files and the file on the storage disk. The
// file is written first and the row second, so a row always has its file;
// a failure in between leaves no row, and the file is removed.
@Injectable()
export class CvsService {
  private readonly logger = new Logger(CvsService.name);

  constructor(
    private readonly cvs: CvsRepository,
    // The default disk from StorageModule: a folder in development, an
    // in-memory disk in tests
    private readonly disk: StorageDisk,
  ) {}

  list(): Promise<CvView[]> {
    return this.cvs.list();
  }

  async upload(file: UploadedCv): Promise<CvView> {
    // By its first bytes, not by the type or the name the browser sent:
    // those are whatever the client says
    if (!isPdf(file.buffer)) {
      throw new BadRequestException({
        code: 'not_pdf',
        message:
          'Only a PDF can be uploaded. Export your CV to PDF and try again.',
      });
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const same = await this.cvs.findBySha256(sha256);
    if (same) throw duplicate(same.filename);

    const storageKey = `cvs/${randomUUID()}.pdf`;
    await this.disk.put(storageKey, file.buffer, {
      contentType: 'application/pdf',
      contentLength: file.size,
    });
    try {
      return await this.cvs.insert({
        filename: cvFilename(file.originalname),
        storageKey,
        size: file.size,
        sha256,
      });
    } catch (err) {
      await this.disk.delete(storageKey);
      // The same file uploaded twice at once: the second insert loses
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === UNIQUE_VIOLATION) {
        const winner = await this.cvs.findBySha256(sha256);
        throw duplicate(winner?.filename ?? 'another CV');
      }
      throw err;
    }
  }

  // Where the file is and the name to download it with; 404 if no such CV
  async locate(id: number): Promise<{ storageKey: string; filename: string }> {
    const row = await this.cvs.get(id);
    if (!row) throw notFound(id);
    return { storageKey: row.storageKey, filename: row.filename };
  }

  // The row first: once it is gone, nothing points at the file. A file
  // left behind by a failed delete is only wasted space, and is logged.
  async remove(id: number): Promise<void> {
    const storageKey = await this.cvs.delete(id);
    if (!storageKey) throw notFound(id);
    try {
      await this.disk.delete(storageKey);
    } catch (err) {
      this.logger.warn(
        `CV ${id} removed, but its file ${storageKey} was not: ${String(err)}`,
      );
    }
  }
}

const notFound = (id: number) => new NotFoundException(`CV ${id} not found`);

// A PDF by its bytes. Most start with "%PDF-"; the format lets a file carry
// a few bytes before it (a BOM, whitespace), and readers look for it in the
// first 1024, so this does too.
export function isPdf(buffer: Buffer): boolean {
  if (detectContentType(buffer.subarray(0, 16)) === 'application/pdf')
    return true;
  return buffer.subarray(0, 1024).includes('%PDF-');
}

const duplicate = (filename: string) =>
  new ConflictException({
    code: 'cv_duplicate',
    message: `This file is already uploaded as ${filename}.`,
  });

// Multer reads a file name as Latin-1, so "Résumé.pdf" arrives as
// "RÃ©sumÃ©.pdf". Read back as UTF-8 when that gives valid text, keep the
// last path segment only, and cap the length.
export function cvFilename(original: string): string {
  const utf8 = Buffer.from(original, 'latin1').toString('utf8');
  const name = utf8.includes('�') ? original : utf8;
  const base = name.split(/[\\/]/).pop()?.trim() || 'cv.pdf';
  return base.length > 200 ? `${base.slice(0, 196)}.pdf` : base;
}
