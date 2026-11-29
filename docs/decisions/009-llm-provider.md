# 009. OpenAI as the first LLM provider, behind our own client

- Status: Accepted
- Date: 2026-11-28

## Context

M6 adds the first model task: reading a job posting into a checked structure (`JobExtraction`). The provider needs structured output against a JSON schema, a cheap model good enough for extraction, and has to fit a budget of $5 a month.

I already pay for OpenAI, so it needs no new account or billing.

## Decision

OpenAI is the first provider. The service calls it only through our own thin client, `complete(prompt, data, schema) → {data, tokens, cost, latency}`, with two adapters:

- **A fake adapter first:** deterministic answers at zero cost. Tests and development run the whole pipeline (contract, budget, call log, errors) on it without a key or network.
- **The OpenAI adapter last,** on the official SDK with strict structured output. The concrete model is picked by current prices at that step and recorded here.

### The model (2026-11-29)

`gpt-6-luna`, OpenAI's smallest current tier, through the Responses API with strict Structured Outputs. OpenAI's pricing page (developers.openai.com/api/docs/pricing, checked 2026-11-29), per million tokens:

| Model | Input | Cached input | Output | Note |
|---|---|---|---|---|
| **gpt-6-luna** | $0.10 | $0.01 | $0.50 | Chosen: cheapest current model with Structured Outputs |
| gpt-5-nano | $0.05 | $0.005 | $0.40 | Cheaper, but marked deprecated; OpenAI points to GPT-6 Luna |
| gpt-5.6-luna / gpt-5.4-nano | $0.20 | $0.02 | $1.20–1.25 | Twice the input price, no gain for extraction |
| gpt-5.4-mini | $0.75 | $0.075 | $4.50 | The fallback if Luna reads too poorly on the eval set |

**Cost per posting.** About 2,000–3,000 input tokens (the prompt is ~900, the posting the rest) and 300–600 output tokens with `reasoning.effort: low` (reasoning is billed as output): about $0.0003–0.0006. The radar's 200 jobs a day at most is about $2–3.5 a month, inside the $5 budget; the prompt is the same for every call, so OpenAI's prompt cache makes much of the input ten times cheaper.

**Settings.** `AI_OPENAI_MODEL` switches models without code; a model must have its price in `openai_adapter.PRICES` first, or the service refuses to start, since its cost couldn't be counted against the budget. `AI_OPENAI_EFFORT` (default `low`) and the eval set decide whether more thinking is worth it.

Spending is capped twice: a separate OpenAI project with its own key and a monthly limit, and our own `BUDGET_EXCEEDED` check in NestJS before every call, based on the call log.

## Alternatives considered

- **Anthropic or Gemini.** Both have structured output and cheap models. But a new account and billing for the same task, with no clear gain for extraction.
- **LiteLLM or another universal wrapper.** One API for every provider. But structured output is the core of the project and differs most between providers; a wrapper hides those differences until they break. One method and one adapter are about 50 lines, and LiteLLM can still go behind the same interface later.
- **A local model (Ollama).** Free per call. But weaker at strict schemas, and it needs a machine running it, which the deploy in M7 doesn't have.

## Consequences

- Easier: no new billing, and the pipeline is built and tested for free on the fake adapter. Switching provider is one new adapter.
- Harder: the strict-schema rules are OpenAI's (every field required, no extra keys), so `JobExtraction` is shaped to them. Another provider may need its own schema translation in its adapter.
- Revisit if extraction accuracy on the eval set is below the baseline, or if the monthly cost goes over budget. The first eval run (2026-11-29, prompt v2) kept the choice: gpt-6-luna beats the baseline on level (100% vs 55%), where from and must-have recall at $0.00035 a posting; a bigger model isn't needed yet.
