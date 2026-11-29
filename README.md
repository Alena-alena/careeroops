# CareerOops

A job radar with AI fit assessment: it watches the career pages of companies I chose, reads each posting and tells me how well my experience fits.

## Structure

| Folder | What lives there |
|---|---|
| `apps/web` | React + Vite frontend |
| `apps/api` | NestJS backend: owns the data and the logic |
| `services/ai` | Python AI service (FastAPI): reads postings and CVs with a model, stateless |
| `infra` | docker-compose for Postgres |
| `docs/decisions` | Why the stack and key choices are the way they are |
| `docs/sql-queries.md` | Read-only SQL for open jobs per company, new this week and what changed |

Each file in `docs/decisions` records one decision: the context, the choice, the alternatives and the consequences. A new decision gets the next number. When a decision changes, a new record replaces it and the old one is marked Superseded instead of being edited. Records refer to the plan in two scales: stage 1 is the MVP, built in milestones M0–M8, and stages 2–5 come after it.

## Requirements

Node 24 (see `.nvmrc`), Docker, pnpm in the version pinned in `package.json` (the simplest way: run `corepack enable` once), and [uv](https://docs.astral.sh/uv/) for the Python service: it installs the Python version in `services/ai/.python-version` by itself.

## Quick start

```bash
cp .env.example .env            # then set your own POSTGRES_PASSWORD and AI_INTERNAL_TOKEN
pnpm install
(cd services/ai && uv sync)     # the Python service's dependencies
pnpm db:up && pnpm db:migrate   # start Postgres and apply the migrations
pnpm db:seed                    # optional: six demo job boards to start with
pnpm dev                        # then open http://localhost:5173
```

The bottom of the sidebar should say "API ok · DB ok".

## Run

### Everything at once

`pnpm dev` starts Postgres, waits until it is healthy, then runs the API, the web app and the AI service together in one terminal. Lines are prefixed with `apps/api dev:`, `apps/web dev:` and `services/ai dev:`. Ctrl+C stops all three; Postgres keeps running until `pnpm db:down`.

To run one part alone:

```bash
pnpm dev:api   # NestJS in watch mode on PORT (3000)
pnpm dev:web   # Vite on http://localhost:5173, proxies /api to the API
pnpm dev:ai    # FastAPI on AI_PORT (8000), docs at /docs
```

More on each part: [apps/api/README.md](apps/api/README.md), [apps/web/README.md](apps/web/README.md) and [services/ai/README.md](services/ai/README.md).

### Checks

```bash
pnpm lint   # oxlint in every app; ruff and mypy in the AI service
pnpm test   # unit tests: vitest in the apps, pytest in the AI service
pnpm test:db   # API tests that run real SQL against a separate careeroops_test database; needs pnpm db:up
```

CI (`.github/workflows/ci.yml`) runs all of these on every pull request and push to `main`, the database tests against a throwaway Postgres. Locally, run `pnpm test:db` before a pull request that touches repositories, migrations or the sync: much of that behaviour lives in SQL and only these tests check it.

### Database

```bash
pnpm db:up             # start Postgres in Docker and wait until it is healthy
pnpm db:ps             # show the container and its health
pnpm db:psql           # open psql; add -c "select 1;" for a one-off query
pnpm db:down           # stop; the data stays in the pgdata volume
```

Data survives `db:down`. `pnpm db:down -v` also deletes the volume, and with it all data.

The `.env` file lives in the repo root, while compose looks for it next to the compose file. So plain compose commands need `--env-file .env`:

```bash
docker compose -f infra/docker-compose.yml --env-file .env ps
```

To drop the flag on your machine, link the file once (git ignores the link): `ln -s ../.env infra/.env`.

### Migrations

The schema lives in `apps/api/src/db/schema.ts`; drizzle-kit turns changes in it into SQL files in `apps/api/drizzle/`.

```bash
pnpm db:migrate    # apply new migrations; run after db:up and after every pull
pnpm db:seed       # add the demo job boards (only rows, no sync); safe to run again
pnpm db:generate   # after editing schema.ts: write the next migration, then commit it
```

Never edit a migration that is already applied anywhere: databases that ran it won't run it again. Fix mistakes with a new migration.

If `db:migrate` fails with only "exit code 1", drizzle-kit has hidden the reason. The usual one is a password mismatch: `POSTGRES_PASSWORD` is applied only when the volume is created, so after changing it in `.env` run `pnpm db:down -v` (wipes data) or `ALTER USER` in psql.

## Troubleshooting

- **The sidebar says "API unreachable" (red).** The API is not running or failed at startup. Look at the `apps/api dev:` lines: a wrong `DATABASE_URL` is reported there, and `EADDRINUSE` means another process holds port 3000 (often an API started earlier in another tab). Stop it, or set another `PORT` in `.env`.
- **The sidebar says "API ok · DB down" (yellow).** Postgres is stopped: run `pnpm db:up`.
- **Vite started on 5174, not 5173.** An older dev server still holds 5173. Stop it, or use the port Vite printed.
- **`pnpm dev` stops at the database step.** Docker is not running, there is no `.env` (copy it from `.env.example`), `.env` has no `POSTGRES_PASSWORD`, or another Postgres already uses port 5432 ("port is already allocated"): set another `POSTGRES_PORT` in `.env`.
