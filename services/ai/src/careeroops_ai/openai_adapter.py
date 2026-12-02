"""OpenAI as a provider, on its official SDK and the Responses API.

The answer is constrained by strict Structured Outputs: the model can only
produce JSON of the schema's shape. Pydantic still checks it afterwards in
LLMClient, for what a JSON schema can't say (min below max, no duplicate
levels) and for the keywords strict mode doesn't take (see strict_schema).
Decision 009 records the model choice.
"""

import copy
import logging
from typing import Any, Literal

import openai
from openai.types.responses import Response

from careeroops_ai.llm import Answer, LLMProviderError, Message, Price

log = logging.getLogger(__name__)

# US dollars per million tokens, from OpenAI's pricing page
# (developers.openai.com/api/docs/pricing), checked 2026-11-29. A model
# missing here can't be used: its cost couldn't be counted against the
# budget. Prices change: check the page when switching models.
PRICES: dict[str, Price] = {
    "gpt-6-luna": Price(0.10, 0.50, cached_input_per_mtok=0.01),
    "gpt-5.6-luna": Price(0.20, 1.20, cached_input_per_mtok=0.02),
    "gpt-5.4-nano": Price(0.20, 1.25, cached_input_per_mtok=0.02),
    "gpt-5.4-mini": Price(0.75, 4.50, cached_input_per_mtok=0.075),
}

Effort = Literal["none", "low", "medium", "high"]

# Keywords strict Structured Outputs refuses, which Pydantic writes for
# Field(max_length=...) and the like. Pydantic checks them on the answer.
_UNSUPPORTED = {"maxLength", "minLength", "default"}


def strict_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """The schema without the keywords strict mode refuses, every object
    closed and fully required (JobExtraction already is; this guards the
    next schema too)."""
    out = copy.deepcopy(schema)

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            for key in _UNSUPPORTED & node.keys():
                del node[key]
            # A $ref takes no keyword beside it in strict mode: Pydantic
            # writes a field's description next to its model's $ref
            # (Letter.cover_letter), and OpenAI answers 400
            if "$ref" in node:
                for key in node.keys() - {"$ref"}:
                    del node[key]
            if node.get("type") == "object" and "properties" in node:
                node["additionalProperties"] = False
                node["required"] = list(node["properties"])
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(out)
    return out


class OpenAIAdapter:
    def __init__(
        self,
        client: openai.AsyncOpenAI,
        model: str,
        effort: Effort = "low",
        max_output_tokens: int = 4000,
    ) -> None:
        if model not in PRICES:
            raise ValueError(
                f"No price for {model!r}: add it to PRICES from OpenAI's "
                "pricing page first, or its cost can't be counted"
            )
        self.client = client
        self.model = model
        self.price = PRICES[model]
        self.effort = effort
        self.max_output_tokens = max_output_tokens

    async def generate(
        self, messages: list[Message], schema_name: str, schema: dict[str, Any]
    ) -> Answer:
        system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
        conversation = [
            {"role": m["role"], "content": m["content"]}
            for m in messages
            if m["role"] != "system"
        ]
        try:
            # The SDK's overloads type every parameter with its own TypedDicts;
            # these plain dicts are the same shapes
            create: Any = self.client.responses.create
            response: Response = await create(
                model=self.model,
                instructions=system,
                input=conversation,
                text={
                    "format": {
                        "type": "json_schema",
                        "name": schema_name,
                        "schema": strict_schema(schema),
                        "strict": True,
                    }
                },
                reasoning={"effort": self.effort},
                max_output_tokens=self.max_output_tokens,
                # Nothing kept on OpenAI's side: every call stands alone
                store=False,
            )
        except openai.APIError as err:
            # The SDK's own message stays in this log; the body that goes to
            # NestJS gets the kind of failure only
            log.warning("OpenAI call failed: %s", err)
            raise LLMProviderError(f"OpenAI failed ({type(err).__name__})") from err

        usage = response.usage
        input_tokens = usage.input_tokens if usage else 0
        output_tokens = usage.output_tokens if usage else 0
        cached = (
            usage.input_tokens_details.cached_tokens
            if usage and usage.input_tokens_details
            else 0
        )

        spent = Answer(
            text="",
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cached_input_tokens=cached,
        )
        if response.status == "incomplete":
            # Ran out of output tokens or was filtered: asking again the same
            # way would fail the same way. Paid all the same
            reason = (
                response.incomplete_details.reason
                if response.incomplete_details
                else "unknown"
            )
            raise LLMProviderError(f"OpenAI answer incomplete ({reason})", spent=spent)
        if response.status != "completed":
            # failed, cancelled, or a state a later SDK adds: not an answer
            error = getattr(response, "error", None)
            log.warning("OpenAI answer %s: %s", response.status, error)
            raise LLMProviderError(f"OpenAI answer {response.status}", spent=spent)
        refusal = _refusal(response)
        if refusal is not None:
            log.warning("OpenAI refused: %s", refusal)
            raise LLMProviderError("OpenAI refused to answer", spent=spent)
        return Answer(
            text=response.output_text,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cached_input_tokens=cached,
        )


def _refusal(response: Response) -> str | None:
    for item in response.output:
        if item.type != "message":
            continue
        for part in item.content:
            if part.type == "refusal":
                return part.refusal
    return None
