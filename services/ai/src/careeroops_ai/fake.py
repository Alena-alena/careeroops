"""A provider that answers without a model: free, offline, the same every time.

Tests script its answers to drive the client through retries and failures;
development uses one fixed answer per task, so the whole pipeline (NestJS,
budget, call log) runs without a key. It counts tokens roughly (4 characters
each), so the numbers downstream aren't all zero, but costs nothing.
"""

from collections.abc import Callable, Sequence
from typing import Any

from careeroops_ai.llm import Answer, LLMProviderError, Message, Price

# Turns the conversation into the next answer's text
Responder = Callable[[list[Message]], str]


def tokens(text: str) -> int:
    return max(1, len(text) // 4)


class FakeAdapter:
    model = "fake"
    price = Price(input_per_mtok=0, output_per_mtok=0)

    def __init__(self, respond: Responder | Sequence[str | Exception]) -> None:
        """`respond` is a function of the messages, or a script of answers
        given in turn (an Exception in it is raised as a provider failure)."""
        self.calls: list[list[Message]] = []
        if callable(respond):
            self._respond = respond
        else:
            script = list(respond)

            def scripted(_: list[Message]) -> str:
                if not script:
                    raise AssertionError("FakeAdapter ran out of scripted answers")
                answer = script.pop(0)
                if isinstance(answer, Exception):
                    raise LLMProviderError(str(answer)) from answer
                return answer

            self._respond = scripted

    async def generate(
        self, messages: list[Message], schema_name: str, schema: dict[str, Any]
    ) -> Answer:
        # A copy: the client keeps adding to its list
        self.calls.append(list(messages))
        text = self._respond(messages)
        return Answer(
            text=text,
            input_tokens=sum(tokens(m["content"]) for m in messages),
            output_tokens=tokens(text),
        )
