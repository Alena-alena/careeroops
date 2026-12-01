"""Our thin LLM client: one method, complete(), whatever the provider.

The client sends the prompt and the data, checks the answer against a
Pydantic schema and asks once more with the validation errors when it doesn't
match. Each provider is an adapter that only turns messages into raw text and
token counts (decision 009): the fake one now, OpenAI at the end of M6.
"""

import logging
import time
from dataclasses import dataclass
from typing import Any, Literal, Protocol, TypedDict

from pydantic import BaseModel, ValidationError

log = logging.getLogger(__name__)


class Message(TypedDict):
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass(frozen=True)
class Answer:
    """What a provider gave back for one call, before any checking."""

    text: str
    input_tokens: int
    output_tokens: int
    # Of input_tokens, those the provider served from its prompt cache (the
    # same prompt prefix as a recent call): billed at the cached price
    cached_input_tokens: int = 0


@dataclass(frozen=True)
class Price:
    """US dollars per million tokens, as providers list them."""

    input_per_mtok: float
    output_per_mtok: float
    # Cached input, when the provider prices it apart; else as input
    cached_input_per_mtok: float | None = None

    def cost(
        self, input_tokens: int, output_tokens: int, cached_input_tokens: int = 0
    ) -> float:
        cached = min(cached_input_tokens, input_tokens)
        cached_price = (
            self.input_per_mtok
            if self.cached_input_per_mtok is None
            else self.cached_input_per_mtok
        )
        return (
            (input_tokens - cached) * self.input_per_mtok
            + cached * cached_price
            + output_tokens * self.output_per_mtok
        ) / 1_000_000


class Adapter(Protocol):
    """One provider. It only talks to the model; the client does the rest."""

    model: str
    price: Price

    async def generate(
        self, messages: list[Message], schema_name: str, schema: dict[str, Any]
    ) -> Answer:
        """Raise LLMProviderError when the provider fails."""
        ...


@dataclass(frozen=True)
class Usage:
    """Tokens and money over every attempt of one complete() call: a retry
    costs as much as the first try, and the budget has to count it."""

    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: int
    attempts: int


@dataclass(frozen=True)
class Completion[T: BaseModel]:
    data: T
    model: str
    usage: Usage


class LLMError(Exception):
    """Base for the typed errors the endpoint turns into a response."""

    code = "LLM_ERROR"

    def __init__(
        self,
        message: str,
        usage: Usage | None = None,
        spent: Answer | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        # Spent before failing, so NestJS can still log the cost
        self.usage = usage
        # What the failing call itself was billed for, when the provider
        # answered but the answer is unusable (a refusal, a cut-off answer):
        # the client adds it to the call's usage
        self.spent = spent


class LLMProviderError(LLMError):
    """The provider failed: network, timeout, rate limit, refusal."""

    code = "LLM_PROVIDER_ERROR"


class LLMInvalidResponse(LLMError):
    """The answer didn't match the schema, even after one retry."""

    code = "LLM_INVALID_RESPONSE"


MAX_ATTEMPTS = 2


def describe(error: ValidationError) -> str:
    """Validation errors as short lines the model can act on."""
    return "\n".join(
        f"- {'.'.join(str(part) for part in e['loc']) or '(root)'}: {e['msg']}"
        for e in error.errors(include_url=False)
    )


class LLMClient:
    def __init__(self, adapter: Adapter) -> None:
        self.adapter = adapter

    async def complete[T: BaseModel](
        self,
        prompt: str,
        data: str,
        schema: type[T],
        context: dict[str, Any] | None = None,
    ) -> Completion[T]:
        """Ask the model and return its answer as a checked `schema`.

        The prompt is the system message and the data the user message, so
        text from a posting is never read as our instructions. `context`
        reaches the schema's validators (ValidationInfo.context), for checks
        that depend on the request, such as fact ids that must exist.
        """
        messages: list[Message] = [
            {"role": "system", "content": prompt},
            {"role": "user", "content": data},
        ]
        json_schema = schema.model_json_schema()
        input_tokens = output_tokens = cached_tokens = 0
        started = time.perf_counter()

        def usage(attempts: int) -> Usage:
            return Usage(
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cost_usd=self.adapter.price.cost(
                    input_tokens, output_tokens, cached_tokens
                ),
                latency_ms=round((time.perf_counter() - started) * 1000),
                attempts=attempts,
            )

        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                answer = await self.adapter.generate(
                    messages, schema.__name__, json_schema
                )
            except LLMError as err:
                if err.spent:
                    input_tokens += err.spent.input_tokens
                    output_tokens += err.spent.output_tokens
                    cached_tokens += err.spent.cached_input_tokens
                err.usage = usage(attempt)
                raise
            except Exception as err:
                # An adapter should raise LLMProviderError; anything it let
                # through (an SDK error, a bug) still gets the typed shape.
                # Its text stays in this log: SDK messages can carry request
                # details or part of a key, and the body goes to NestJS
                log.exception("Adapter %s failed", self.adapter.model)
                raise LLMProviderError(
                    f"The provider failed ({type(err).__name__})", usage(attempt)
                ) from err
            input_tokens += answer.input_tokens
            output_tokens += answer.output_tokens
            cached_tokens += answer.cached_input_tokens
            try:
                parsed = schema.model_validate_json(answer.text, context=context)
            except ValidationError as err:
                if attempt == MAX_ATTEMPTS:
                    raise LLMInvalidResponse(
                        f"The answer didn't match {schema.__name__} after "
                        f"{MAX_ATTEMPTS} attempts:\n{describe(err)}",
                        usage(attempt),
                    ) from err
                # Logged: what the model got wrong is what a prompt change
                # should fix, worth seeing even when the retry succeeds
                log.warning(
                    "%s attempt %d refused, retrying: %s",
                    schema.__name__,
                    attempt,
                    describe(err),
                )
                # Show the model its own answer and what was wrong with it
                messages += [
                    {"role": "assistant", "content": answer.text},
                    {
                        "role": "user",
                        "content": "Your answer doesn't match the schema:\n"
                        f"{describe(err)}\nReply with the corrected JSON only.",
                    },
                ]
                continue
            return Completion(
                data=parsed, model=self.adapter.model, usage=usage(attempt)
            )
        raise AssertionError("unreachable")  # pragma: no cover
