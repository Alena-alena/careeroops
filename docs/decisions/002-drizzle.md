# 002. Drizzle for the schema, migrations and queries

- Status: Accepted
- Date: 2026-11-26

## Context

The API needs an ORM or query builder for Postgres. The hardest queries the project will have:

- the job feed: filters that are switched on and off by the user, pagination and a count next to each filter option, each counted with all the other filters applied (M2); sorting by verdict and score joins them in M5;
- similar-job search with pgvector in stage 4.

Both are dynamic, SQL-heavy queries. The choice should keep them typed instead of pushing them into raw SQL strings.

## Decision

Drizzle ORM (`drizzle-orm` with the `node-postgres` pool) for the schema and queries, and `drizzle-kit` for generating and applying SQL migrations. The schema is TypeScript in `apps/api/src/db/schema.ts`; migrations are plain SQL files in `apps/api/drizzle/`, committed to the repository.

## Alternatives considered

- **Prisma.** The most tutorials and a polished schema language. But facet counts and vector search go to raw SQL. `$queryRaw` returns untyped rows; TypedSQL types the results of `.sql` files, but their SQL is static, so filters that come and go still mean building strings by hand. The generated client is also a separate build step.
- **TypeORM.** The closest to NestJS docs, with decorators and entities. But query results are weakly typed, and its migrations are generated from entities with less control over the SQL.
- **Plain `pg` with SQL strings.** Full control and nothing to learn. But no types for results, no migration tooling, and building optional filters by string concatenation invites mistakes.

## Consequences

- Easier: queries read almost like SQL and stay typed, including optional conditions and joins. The `vector` column type is supported for stage 4; the database side still needs an image with the pgvector extension and a migration that enables it. Migrations are readable SQL that can be reviewed in a pull request.
- Harder: Drizzle is younger, with fewer answers online and breaking changes between minor versions before 1.0. Versions are pinned in the lockfile, and upgrades are done on purpose.
- Harder: `drizzle-kit migrate` hides the real error behind "exit code 1" in some cases (see the README).
- A migration that has run anywhere is never edited; mistakes are fixed with a new one.
- Revisit if Drizzle cannot express a query we need without raw SQL, or if its migrations block a production deploy flow in stage 5.
