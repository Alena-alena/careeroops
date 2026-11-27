# 007. CV files on a storage disk through @nestjs/storage

- Status: Accepted
- Date: 2026-11-27

## Context

M4 keeps my CVs as uploaded files: PDFs up to 5 MB, a few of them. M7 will read them to draft facts. Nothing analyses them yet; the app keeps them, lists them, opens them and lets an Applied mark name the one I sent.

The app runs on my machine now. A deploy (decided in M7) may go to a host whose disk is wiped on every restart, as on Render's free plan.

## Decision

The files go on a disk of `@nestjs/storage`, Nest's first-party file storage. The database keeps only what the app knows about each file:

- `cv_files`: name, size, `sha256` (the same file uploaded twice is one CV) and the `storage_key` where the file is.
- The disk is a `LocalDisk` on the folder `FILES_DIR` (default `apps/api/storage`, ignored by git). Tests use an `InMemoryDisk`.
- An upload writes the file first and the row second; if the row fails, the file is deleted. A removal deletes the row first; a file left behind is only wasted space and is logged. So a row never points at a missing file.
- A file is a PDF by its first bytes (`detectContentType`), not by its name or the type the browser sent. Multer stops reading past 5 MB (413).
- `serveFile` sends the PDF back with its type, `nosniff`, ETag and ranges.

## Alternatives considered

- **The bytes in Postgres (`bytea`).** One store to back up and no folder to configure, and it survives any deploy. But every file read goes through the database, backups grow with every version, and M7 will hand the file to the Python service, which reads a file more easily than a row.
- **S3 or Cloudflare R2 now.** Survives any deploy, but needs an account and keys before there is a deploy to need it.
- **multer's own disk storage.** Writes files, but with no API for reading, deleting or serving them, and no in-memory version for tests.

## Consequences

- Easier: moving to S3 or R2 for a deploy means changing the disk in `app.module.ts` to an `S3Disk`; the CV code doesn't change.
- Easier: tests run without a folder; e2e tests swap the disk.
- Harder: the folder must be backed up together with the database, or a restored database points at files that aren't there.
- Harder: a deploy on a host without a lasting disk must use S3 or R2 from the start.
