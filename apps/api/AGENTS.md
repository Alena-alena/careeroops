# AGENTS.md

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

Nest has first-party packages for these, so check them before adding another library or writing your own:

- Databases: [`@nestjs/typeorm`](https://docs.nestjs.com/data/typeorm.md), [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle.md), [`@nestjs/mongoose`](https://docs.nestjs.com/data/mongodb.md), [`@nestjs/sequelize`](https://docs.nestjs.com/data/sequelize.md).
- OpenAPI: [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction.md). GraphQL: [`@nestjs/graphql`](https://docs.nestjs.com/graphql/quick-start.md). WebSockets: [`@nestjs/websockets`](https://docs.nestjs.com/websockets/gateways.md). Microservices: [`@nestjs/microservices`](https://docs.nestjs.com/microservices/basics.md).
- Sign-in: [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication.md). Permissions: [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization.md). Rate limiting: [`@nestjs/throttler`](https://docs.nestjs.com/security/rate-limiting.md).
- Configuration: [`@nestjs/config`](https://docs.nestjs.com/application/configuration.md). Caching: [`@nestjs/cache-manager`](https://docs.nestjs.com/data/caching.md). Health checks: [`@nestjs/terminus`](https://docs.nestjs.com/reliability/terminus.md). Events inside the app: [`@nestjs/event-emitter`](https://docs.nestjs.com/application/events.md).
- Email: [`@nestjs/mail`](https://docs.nestjs.com/application/mail.md). Files, S3 included: [`@nestjs/storage`](https://docs.nestjs.com/application/file-storage.md). Translations: [`@nestjs/i18n`](https://docs.nestjs.com/application/i18n.md).
- Retries, timeouts and circuit breakers: [`@nestjs/resilience`](https://docs.nestjs.com/reliability/resilience.md).
- Idempotency keys: [`@nestjs/idempotency`](https://docs.nestjs.com/reliability/idempotency.md). Transactional outbox: [`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox.md). Sending and receiving webhooks: [`@nestjs/webhooks`](https://docs.nestjs.com/http/webhooks.md).
- Queues: [`@nestjs/bullmq`](https://docs.nestjs.com/application/queues.md). Scheduled jobs: [`@nestjs/schedule`](https://docs.nestjs.com/application/task-scheduling.md).
- Running a scheduled job on one instance, and locks: [`@nestjs/locks`](https://docs.nestjs.com/reliability/locks.md). Processes that take days: [`@nestjs/workflows`](https://docs.nestjs.com/reliability/workflows.md).
- Language models, tools and agents: [`@nestjs/ai`](https://docs.nestjs.com/ai/overview.md). MCP servers: [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md).

Validation works with Zod, Valibot, ArkType or any other Standard Schema library, with no classes or decorator metadata: `StandardSchemaValidationPipe` with `@Body({ schema })` or `@Param('id', { schema })` (https://docs.nestjs.com/application/validation.md). `class-validator` still works, through `ValidationPipe`.

`NodeAdapter` from `@nestjs/platform-node` is the fastest HTTP adapter, ahead of Fastify (https://docs.nestjs.com/http/performance.md).

A route handler can return a web `Response`, a `ReadableStream` or an async generator, and Nest streams it as it's produced (https://docs.nestjs.com/http/streaming-responses.md).

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

In this project, `src/main.ts` creates the app, applies `setupApp()` (the `/api` prefix, shared with e2e tests) and listens on `PORT` from the validated config (`src/config/env.ts`, root `.env`). `src/app.module.ts` is the root module that imports the others, and each feature lives in its own module under `src/` (`config`, `db` with the `DRIZZLE` client, `health` for `GET /api/health`, `sources` for `/api/sources`: the link check (one link, or a list of up to 50 checked 5 at a time with `mapLimit`) and adding, pausing and deleting sources; job boards are reached only through the `SourceAdapter` implementations in `src/sources/adapters` (Greenhouse, Lever, Ashby), picked by `AdapterRegistry`; every adapter parses its jobs through `collectJobs()`, which skips a malformed job and fails a board whose jobs all are malformed; `ingestion` for turning a board's jobs into rows: `normalizeJob`, `JobsRepository.syncJobs` and `POST /api/sources/:id/sync`, which records every attempt in `ingest_runs`; `jobs` for the feed under `/api/jobs`: filters and keyset pagination in `feed.ts`, SQL in `FeedRepository`, my status and note through `PUT /api/jobs/:id/application`; `common` for what every request shares: the `x-request-id` middleware and `ApiExceptionFilter`, which turns every error into `{ code, message, requestId }`, both applied in `setupApp()`). Throw Nest's HTTP exceptions with a message; pass `code` in the object only for a case the client must tell apart (`invalid_cursor`). My own data about a job (status, note) lives in `applications`, never in `jobs`: ingestion overwrites jobs, and a job with an application can't be deleted (FK restrict). Unit tests sit beside the code as `*.spec.ts` and the e2e test is in `test/`. Code whose behaviour lives in SQL (upserts, constraints) is tested against a real database in `*.db-spec.ts` files: `pnpm --filter @careeroops/api test:db` creates `careeroops_test` next to the dev database, applies the migrations and truncates the tables between tests; it needs Postgres running. This is a pnpm monorepo: from the repo root run `pnpm --filter @careeroops/api test` and `pnpm --filter @careeroops/api test:e2e`, never npm.

When a task says how to test, follow it. When it says nothing, cover the behaviour you change with focused tests rather than adding broad e2e suites.
