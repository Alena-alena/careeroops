# CareerOops

A job radar with AI fit assessment: it watches the career pages of companies I chose, reads each posting and tells me how well my experience fits.

## The problem

Job hunting as a senior frontend engineer moving towards AI work means reading hundreds of postings a week across company boards and aggregators, most of them a poor fit, and judging each one against the same CV from memory. Job sites rank by keywords and recency, not by whether *my* experience covers what the role actually needs.

CareerOops checks the boards I chose every morning, reads each new posting with a model into structured fields, and gives every job two independent signals: a **fit score** counted by code (skills, location, work format, pay) and an **AI verdict** (Ready, Stretch or Not yet) that must cite facts from my profile as evidence. I rate the verdicts I disagree with, and those ratings measure the AI.

## How it works

```mermaid
flowchart LR
  boards["Company boards<br/>Greenhouse, Lever, Ashby,<br/>Personio, Teamtailor, Workable"] --> radar
  agg["Aggregators<br/>Himalayas saved searches"] --> radar
  subgraph api["NestJS API · owns the data"]
    radar["Daily radar<br/>sync, dedupe, close"] --> score["Fit score<br/>code, free"]
    radar --> queue["New and changed jobs"]
  end
  queue -->|"posting"| ai
  ai -->|"fields, validated"| api
  api -->|"fields + my facts"| ai
  ai -->|"verdict citing fact ids"| api
  subgraph ai["Python AI service · stateless"]
    read["extract_job"]
    assess["assess_fit"]
    cv["parse_cv"]
  end
  api <--> db[("Postgres")]
  web["React app<br/>Feed, Profile, Sources, AI quality"] <--> api
```

- **NestJS owns the data and the rules; Python only talks to the model.** Every model answer comes back as JSON checked by a schema on both sides (zod and Pydantic, one shared example tested by both), and an assessment that cites a fact id the profile doesn't have is rejected.
- **The model is the last step, not the first.** Each AI feature was built first on a free fake provider with a no-AI baseline, so the numbers below say what the model adds.
- **Money is capped in code.** Every call is logged with its cost and checked against a monthly budget before it is made; new jobs are read and assessed only up to a limit per sync.

The reasons behind each choice are in [docs/decisions](docs/decisions): [NestJS + Python](docs/decisions/001-nestjs-python.md), [Drizzle](docs/decisions/002-drizzle.md), [the daily radar](docs/decisions/003-daily-radar.md), [Himalayas](docs/decisions/004-himalayas.md), [one job, one card](docs/decisions/005-one-job-one-card.md), [skill matching](docs/decisions/006-skill-matching.md), [file storage](docs/decisions/007-file-storage.md), [the fit score](docs/decisions/008-fit-score.md), [the LLM provider](docs/decisions/009-llm-provider.md), [EU job boards](docs/decisions/010-eu-ats-feeds.md), [no hosted copy](docs/decisions/011-local-only.md) and [tailored resumes](docs/decisions/012-tailored-resumes.md).

## The three numbers

| | Value | Goal | How it is measured |
|---|---|---|---|
| **Agreement** with my judgement | not measured yet: needs 20+ rated verdicts | 75% | Agree / Disagree on each assessed job; the AI quality page counts it |
| **Reading accuracy** | 89% of fields (code-only baseline: see the AI quality page) | 85% | `extract_job/v2` with gpt-6-luna on 20 hand-labelled postings (`apps/api/eval`) |
| **Cost per job** | about $0.0011: $0.00035 to read it, $0.00073 to assess it | under $0.01 | the call log, averaged over 402 readings and 125 assessments |

The AI quality page in the app shows all three live, with what to do next for each.

**Tailored resumes** are checked the same way (`pnpm --filter @careeroops/api eval:resume`): a resume is written for my 10 newest Ready or Stretch jobs and each line is checked against the facts it cites. The first run (1 December, `tailor_resume/v1`) had 2 of 10 answers refused: the model copied skills with their level ("React (some)"). With the level stripped in code: 0 refused, 2 needing the one retry, 0 of 127 lines weakly supported or filed under another company's role, 81% of my facts used, about $0.0007 a resume.

## Seeing it

There is no hosted copy (decision [011](docs/decisions/011-local-only.md)): run it with one command (below), or watch the recorded walkthrough. The script and the story behind the project are in [docs/demo.md](docs/demo.md).

## Structure

| Folder | What lives there |
|---|---|
| `apps/web` | React + Vite frontend |
| `apps/api` | NestJS backend: owns the data and the logic |
| `services/ai` | Python AI service (FastAPI): reads postings and CVs with a model, stateless |
| `infra` | docker-compose: Postgres for development, the whole app behind the `app` profile |
| `docs/decisions` | Why the stack and key choices are the way they are |
| `docs/sql-queries.md` | Read-only SQL for open jobs per company, new this week and what changed |

Each file in `docs/decisions` records one decision: the context, the choice, the alternatives and the consequences. A new decision gets the next number. When a decision changes, a new record replaces it and the old one is marked Superseded instead of being edited. Records refer to the plan in two scales: stage 1 is the MVP, built in milestones M0–M7, and stages 2–5 come after it.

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

### Everything in Docker

One command from a clean clone, no Node, pnpm or Python on the machine (only Docker):

```bash
cp .env.example .env    # set POSTGRES_PASSWORD and AI_INTERNAL_TOKEN
pnpm app:up             # or: docker compose -f infra/docker-compose.yml --env-file .env --profile app up --build -d --wait
```

It builds three images, starts Postgres, applies the migrations, then the AI service, the API and the web app, and returns once all of them are healthy. Open http://localhost:8080 (`WEB_PORT` in `.env` changes it). `pnpm app:logs` follows the logs and `pnpm app:down` stops everything; the data and uploaded CVs stay in Docker volumes. With `AI_PROVIDER=fake` (the default) no model is called; set `AI_PROVIDER=openai` and `AI_OPENAI_API_KEY` for real readings.

This is for running the app, not for working on it: there is no hot reload. For development use `pnpm dev` below.

### Everything at once (development)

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
