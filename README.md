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

Run instructions are added as the apps appear.
