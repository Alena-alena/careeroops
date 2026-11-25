# CareerOops

A job radar with AI fit assessment: it watches the career pages of companies I chose, reads each posting and tells me how well my experience fits.

## Structure

| Folder | What lives there |
|---|---|
| `apps/web` | React + Vite frontend |
| `apps/api` | NestJS backend: owns the data and the logic |
| `infra` | docker-compose for Postgres |
| `docs/decisions` | Why the stack and key choices are the way they are |

The Python AI service (`services/ai`) is added in M3.

## Requirements

Node 24 (see `.nvmrc`), Docker, and pnpm in the version pinned in `package.json`. The simplest way to get it: run `corepack enable` once.

## Run

### Database

```bash
cp .env.example .env   # then set your own POSTGRES_PASSWORD
pnpm db:up             # start Postgres in Docker
pnpm db:ps             # wait for "healthy"
pnpm db:psql           # open psql; add -c "select 1;" for a one-off query
pnpm db:down           # stop; the data stays in the pgdata volume
```

Data survives `db:down`. `docker compose down -v` also deletes the volume, and with it all data.

The `.env` file lives in the repo root, while compose looks for it next to the compose file. So plain compose commands need `--env-file .env`:

```bash
docker compose -f infra/docker-compose.yml --env-file .env ps
```

To drop the flag on your machine, link the file once (git ignores the link): `ln -s ../.env infra/.env`.

The API and web app instructions are added as the apps appear.
