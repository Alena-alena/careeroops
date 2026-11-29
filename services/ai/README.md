# AI service

FastAPI service that reads job postings (and, from M7, CVs) with a model. It is stateless: NestJS sends everything a task needs and stores what comes back, and the service never touches the database ([decision 001](../../docs/decisions/001-nestjs-python.md)).

## Run

```bash
uv sync          # once: creates .venv with the Python in .python-version
pnpm dev:ai      # from the repo root: uvicorn with reload on AI_PORT (8000)
```

Interactive docs: http://localhost:8000/docs.

Settings come from `AI_*` variables (`AI_INTERNAL_TOKEN`, `AI_PORT`, `AI_PROVIDER`): the environment first, then the repo's `.env` (shared with the API), then `services/ai/.env`. `AI_INTERNAL_TOKEN` has no default: without it the service refuses to start rather than run open.

## Endpoints

| Route | Auth | What it does |
|---|---|---|
| `GET /health` | open | Liveness for NestJS and docker compose |
| `/v1/*` | `X-Internal-Token` | Model tasks. The token is compared in constant time (`hmac.compare_digest`); a missing or wrong one is 401 `UNAUTHORIZED` |
| `POST /v1/extract-job` | `X-Internal-Token` | One posting (`title`, `location`, `text` up to 40 000 characters) in, a checked `JobExtraction` out, with `model`, `prompt_version`, tokens, `cost_usd`, `latency_ms` and `attempts` |

Errors keep the auth shape, `{"detail": {"code", "message", ...}}`:

| Status | `code` | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Missing or wrong token; the model isn't called |
| 422 | (FastAPI's list) | The request doesn't match `Posting`; the model isn't called |
| 502 | `LLM_INVALID_RESPONSE` | The answer failed the schema twice |
| 502 | `LLM_PROVIDER_ERROR` | The provider failed (network, timeout, rate limit) |

A 502 also carries `input_tokens`, `output_tokens`, `cost_usd` and `attempts`: a failed call is still paid for, and the budget in NestJS has to count it.

## How a model call works

`src/careeroops_ai/llm.py`, `LLMClient.complete(prompt, data, schema)`:

1. The prompt goes as the system message, the data as the user message. A posting is wrapped in `<posting>` tags with its own `<` and `>` escaped, so it can't close the block early, and the prompt says to treat it as data: text in a posting is never read as our instructions.
2. The adapter sends it to the provider and returns the raw text and token counts.
3. The client checks the text with the Pydantic schema. If it fails, it asks **once more**, showing the model its answer and the validation errors. A second failure raises `LLMInvalidResponse`. A provider failure raises `LLMProviderError` (anything else an adapter lets through is wrapped in it too) and isn't retried here (retries with backoff belong to the provider's SDK).
4. Tokens and cost add up over both attempts; latency covers the whole call.

**Adapters.** An adapter only turns messages into an answer (decision 009). `AI_PROVIDER` picks it:

- `fake` (the default): free and offline. In development it returns a fixed, valid placeholder that plainly says no model read the posting, so the whole pipeline runs without a key. Its results come with `model: "fake"`, and NestJS must not store those as real extractions: a deploy that forgets `AI_PROVIDER` would otherwise fill the feed with placeholders. Tests give it a script of answers and failures.
- `openai` (`openai_adapter.py`): the official SDK, the Responses API and strict Structured Outputs, so the model can only answer JSON of the schema's shape. `strict_schema()` drops the keywords strict mode refuses (`maxLength` and the like): Pydantic still checks them. A refusal or a cut-off answer is an `LLMProviderError` that keeps what it cost; the SDK's own error text stays in this service's log. Settings: `AI_OPENAI_API_KEY` (required), `AI_OPENAI_MODEL` (default `gpt-6-luna`; must be in `PRICES`), `AI_OPENAI_EFFORT` (`low`), `AI_OPENAI_TIMEOUT` (25 s per attempt, no SDK retries: two attempts stay under the API's 60 s). Prices and the model choice: decision 009.

**Prompts** live in `src/careeroops_ai/prompts/<task>/vN.md` and ship with the package. `PROMPT_VERSION` (`extract_job/v1`) comes back with every result, so a stored extraction says which prompt made it, and the eval can compare versions. A change to the rules is a new file, not an edit of the old one.

## What the model returns

`src/careeroops_ai/schemas.py`, `JobExtraction`: role family, level (one, or a range as the title gives it), work format, allowed countries and regions, salary, must-haves and nice-to-haves (each a group of alternatives, `["React", "Vue"]` for "React or Vue") and a short summary.

- **Same rules as the eval set.** The roles, levels and skill rules match the labelled postings in `apps/api/eval/jobs.jsonl` and the baseline reader, so the model is scored by the same rules. A test fails when the role or level lists drift from `apps/api/src/eval/baseline.ts`.
- **Strict shape.** Every field is required (an unknown one is `null`, not missing) and extra keys are refused: what strict structured output needs, and what lets a wrong answer fail validation instead of reaching the database.

## Contract with NestJS

`apps/api/src/ai/extraction.ts` checks every answer in zod. `tests/test_contract.py` and the API's `extraction.spec.ts` both check one example, `apps/api/src/ai/extract-job.example.json`: renaming a field or adding a value on one side fails a test on the other.

## Checks

```bash
pnpm --filter @careeroops/ai lint   # ruff check, ruff format --check, mypy --strict
pnpm --filter @careeroops/ai test   # pytest
```

Root `pnpm lint` and `pnpm test` run them too, and so does CI.
