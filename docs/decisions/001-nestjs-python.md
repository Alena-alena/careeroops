# 001. NestJS for the backend, Python for the AI service

- Status: Accepted
- Date: 2026-11-26

## Context

CareerOops stores jobs, sources and my profile, syncs company boards every day and serves an API to the React app. From M3 it also uses a model: first to extract structured fields from job postings, and in M5 to assess how well each job fits.

The two halves pull in different directions:

- The data side is a typical web backend: schema, migrations, validation, scheduled jobs, an HTTP API. My strongest language is TypeScript, and the frontend is TypeScript too.
- The AI side lives in the Python ecosystem: model SDKs get new features there first, and evaluation, embeddings and document parsing have their best libraries in Python. The roles I am aiming for (AI engineering, forward deployed engineering) expect Python.

## Decision

NestJS is the main backend and owns all data and business logic. AI work goes to a separate, stateless FastAPI service (`services/ai`), added in M3 with the first model task.

NestJS calls the AI service over HTTP with an internal token. The AI service never touches the database: it gets everything it needs in the request and returns a result that NestJS stores.

## Alternatives considered

- **Everything in Node.** One language and one process. But the AI libraries in TypeScript lag behind Python ones, and I would not practise the Python the target roles require.
- **Everything in Python (FastAPI with SQLAlchemy).** One language for the whole backend. But I lose my strongest stack, and NestJS gives modules and dependency injection in the same shape as Angular, which I already know well.
- **AI as a library inside NestJS, Python only for scripts.** Fewer moving parts. But the model code would then be TypeScript after all, and offline evaluation scripts would drift away from the code that runs in production.

## Consequences

- Easier: each side uses the ecosystem it is best in. The AI service can be changed, scaled or replaced without touching the data model, and NestJS does not depend on the model or provider.
- Harder: two languages, two processes and a contract between them. Request and response shapes have to be kept in sync by hand until there is a shared schema (OpenAPI or JSON Schema). When the service arrives, `pnpm dev` has to be extended to start it too.
- Harder: every model call is a network hop with its own timeouts, retries and error handling in NestJS.
- Revisit after M5, once fit assessment ships: if the AI service is still a thin wrapper around one SDK call, it costs more than it gives, and the calls can move into NestJS.
