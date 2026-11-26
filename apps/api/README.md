# CareerOops API

NestJS backend: owns the data and the business logic. How to run the whole project is in the [root README](../../README.md).

```bash
pnpm dev:api                               # from the repo root: start in watch mode on PORT (3000)
pnpm --filter @careeroops/api test         # unit tests (Vitest)
pnpm --filter @careeroops/api test:e2e     # HTTP tests against the app
pnpm --filter @careeroops/api lint         # oxlint
```

All routes live under `/api`. Configuration comes from the root `.env` and is validated at startup (`src/config/env.ts`): the app refuses to start if a variable is missing or malformed.

## Routes

| Route | What it does |
|---|---|
| `GET /api/health` | API and database status; 503 when the database is down |
| `POST /api/sources/check` | Reads a job board out of `{ "link" }` and answers `found`, `duplicate`, `not_found` or `unsupported`; saves nothing |

Request bodies are validated with Zod: a handler declares `@Body({ schema })`, and the `StandardSchemaValidationPipe` from `setupApp()` answers 400 when the body doesn't match.
