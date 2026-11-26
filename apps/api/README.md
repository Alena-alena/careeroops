# CareerOops API

NestJS backend: owns the data and the business logic. How to run the whole project is in the [root README](../../README.md).

```bash
pnpm dev:api                               # from the repo root: start in watch mode on PORT (3000)
pnpm --filter @careeroops/api test         # unit tests (Vitest)
pnpm --filter @careeroops/api test:e2e     # HTTP tests against the app
pnpm --filter @careeroops/api test:db      # repository tests on real Postgres (careeroops_test); needs pnpm db:up
pnpm --filter @careeroops/api lint         # oxlint
LIVE_API=1 pnpm --filter @careeroops/api test greenhouse.adapter.live   # adapter against the real Greenhouse API
```

All routes live under `/api`. Configuration comes from the root `.env` and is validated at startup (`src/config/env.ts`): the app refuses to start if a variable is missing or malformed.

## Routes

| Route | What it does |
|---|---|
| `GET /api/health` | API and database status; 503 when the database is down |
| `GET /api/sources` | All sources with their company, job counts and newest run (`lastRun`), by company name. Counts: `openJobs`, `newJobs` (open, first seen in the last 7 days), `totalJobs` and `markedJobs` (with an application row): deleting the source keeps `markedJobs` and removes the rest |
| `POST /api/sources` | Adds the board from `{ "link" }` if the check answers `found`: 201 with the source, 409 if it is already a source (with `sourceId`), 422 if the link is not a supported board |
| `POST /api/sources/check` | Reads a job board out of `{ "link" }` and answers `found`, `duplicate`, `not_found` or `unsupported`; saves nothing. 502 if the board did not answer |
| `POST /api/sources/check-batch` | `{ "links": [...] }`, 1 to 50: one result per link, in order, 5 boards checked at a time. Each line gets the single check's answer, plus `repeat` (with `sameAs`, the 0-based line that names the same board) and `unavailable` (the board did not answer: that line only, not a 502 for the list) |
| `PATCH /api/sources/:id` | `{ "paused": true \| false }`: pauses or resumes a source; 404 if there is none |
| `POST /api/sources/:id/sync` | Reads the board and makes the source's jobs match it; 200 with the run (`new`, `updated`, `unchanged`, `closed` counts). 409 if the source is paused or already syncing, 422 if the board is gone, 502 if it did not answer: the run is recorded as failed and no job is closed |
| `DELETE /api/sources/:id` | 200 with `{ deletedJobs, keptJobs }`: its runs and the jobs I never touched are deleted; jobs with an application row (a status or a note) stay, closed and with no source. 404 if there is none |

Request bodies are validated with Zod: a handler declares `@Body({ schema })`, and the `StandardSchemaValidationPipe` from `setupApp()` answers 400 when the body doesn't match.
