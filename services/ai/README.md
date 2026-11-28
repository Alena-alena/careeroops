# AI service

FastAPI service that reads job postings (and, from M7, CVs) with a model. It is stateless: NestJS sends everything a task needs and stores what comes back, and the service never touches the database ([decision 001](../../docs/decisions/001-nestjs-python.md)).

## Run

```bash
uv sync          # once: creates .venv with the Python in .python-version
pnpm dev:ai      # from the repo root: uvicorn with reload on AI_PORT (8000)
```

Interactive docs: http://localhost:8000/docs.

Settings come from `AI_*` variables: the environment first, then the repo's `.env` (shared with the API), then `services/ai/.env`. `AI_INTERNAL_TOKEN` has no default: without it the service refuses to start rather than run open.

## Endpoints

| Route | Auth | What it does |
|---|---|---|
| `GET /health` | open | Liveness for NestJS and docker compose |
| `/v1/*` | `X-Internal-Token` | Model tasks. The token is compared in constant time (`hmac.compare_digest`); a missing or wrong one is 401 `UNAUTHORIZED` |

## What the model returns

`src/careeroops_ai/schemas.py`, `JobExtraction`: role family, level (one, or a range as the title gives it), work format, allowed countries and regions, salary, must-haves and nice-to-haves (each a group of alternatives, `["React", "Vue"]` for "React or Vue") and a short summary.

- **Same rules as the eval set.** The roles, levels and skill rules match the labelled postings in `apps/api/eval/jobs.jsonl` and the baseline reader, so the model is scored by the same rules. A test fails when the role or level lists drift from `apps/api/src/eval/baseline.ts`.
- **Strict shape.** Every field is required (an unknown one is `null`, not missing) and extra keys are refused: what strict structured output needs, and what lets a wrong answer fail validation instead of reaching the database.

## Checks

```bash
pnpm --filter @careeroops/ai lint   # ruff check, ruff format --check, mypy --strict
pnpm --filter @careeroops/ai test   # pytest
```

Root `pnpm lint` and `pnpm test` run them too, and so does CI.
