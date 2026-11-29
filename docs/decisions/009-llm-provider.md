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

Spending is capped twice: a separate OpenAI project with its own key and a monthly limit, and our own `BUDGET_EXCEEDED` check in NestJS before every call, based on the call log.

## Alternatives considered

- **Anthropic or Gemini.** Both have structured output and cheap models. But a new account and billing for the same task, with no clear gain for extraction.
- **LiteLLM or another universal wrapper.** One API for every provider. But structured output is the core of the project and differs most between providers; a wrapper hides those differences until they break. One method and one adapter are about 50 lines, and LiteLLM can still go behind the same interface later.
- **A local model (Ollama).** Free per call. But weaker at strict schemas, and it needs a machine running it, which the deploy in M7 doesn't have.

## Consequences

- Easier: no new billing, and the pipeline is built and tested for free on the fake adapter. Switching provider is one new adapter.
- Harder: the strict-schema rules are OpenAI's (every field required, no extra keys), so `JobExtraction` is shaped to them. Another provider may need its own schema translation in its adapter.
- Revisit if extraction accuracy on the eval set is below the baseline, or if the monthly cost goes over budget.
