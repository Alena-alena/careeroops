import asyncio
import json

import pytest
from pydantic import BaseModel

from careeroops_ai.fake import FakeAdapter
from careeroops_ai.llm import (
    LLMClient,
    LLMInvalidResponse,
    LLMProviderError,
    Price,
)


class Pet(BaseModel):
    name: str
    legs: int


GOOD = json.dumps({"name": "Rex", "legs": 4})
BAD = json.dumps({"name": "Rex"})


def complete(adapter: FakeAdapter) -> object:
    return asyncio.run(LLMClient(adapter).complete("Read a pet", "Rex, 4 legs", Pet))


def test_a_valid_answer_comes_back_checked() -> None:
    adapter = FakeAdapter([GOOD])
    result = asyncio.run(LLMClient(adapter).complete("Read a pet", "Rex", Pet))
    assert result.data == Pet(name="Rex", legs=4)
    assert result.model == "fake"
    assert result.usage.attempts == 1
    assert result.usage.input_tokens > 0
    assert result.usage.output_tokens > 0
    assert result.usage.cost_usd == 0


def test_prompt_is_the_system_message_and_data_the_user_message() -> None:
    adapter = FakeAdapter([GOOD])
    asyncio.run(LLMClient(adapter).complete("Read a pet", "Rex", Pet))
    assert adapter.calls == [
        [
            {"role": "system", "content": "Read a pet"},
            {"role": "user", "content": "Rex"},
        ]
    ]


def test_an_invalid_answer_is_retried_once_with_the_errors() -> None:
    adapter = FakeAdapter([BAD, GOOD])
    result = asyncio.run(LLMClient(adapter).complete("Read a pet", "Rex", Pet))
    assert result.data.legs == 4
    assert result.usage.attempts == 2
    retry = adapter.calls[1]
    assert retry[2] == {"role": "assistant", "content": BAD}
    assert retry[3]["role"] == "user"
    assert "legs" in retry[3]["content"]


def test_broken_json_is_retried_too() -> None:
    adapter = FakeAdapter(["not json", GOOD])
    result = asyncio.run(LLMClient(adapter).complete("Read a pet", "Rex", Pet))
    assert result.usage.attempts == 2


def test_a_second_invalid_answer_is_a_typed_error_with_its_cost() -> None:
    adapter = FakeAdapter([BAD, BAD])
    with pytest.raises(LLMInvalidResponse) as caught:
        complete(adapter)
    assert caught.value.code == "LLM_INVALID_RESPONSE"
    assert "legs" in caught.value.message
    assert caught.value.usage is not None
    assert caught.value.usage.attempts == 2
    assert caught.value.usage.input_tokens > 0
    assert len(adapter.calls) == 2


def test_a_provider_failure_is_not_retried() -> None:
    adapter = FakeAdapter([TimeoutError("timed out")])
    with pytest.raises(LLMProviderError) as caught:
        complete(adapter)
    assert caught.value.code == "LLM_PROVIDER_ERROR"
    assert caught.value.usage is not None
    assert caught.value.usage.attempts == 1
    assert len(adapter.calls) == 1


def test_a_provider_failure_on_the_retry_keeps_the_first_cost() -> None:
    adapter = FakeAdapter([BAD, TimeoutError("timed out")])
    with pytest.raises(LLMProviderError) as caught:
        complete(adapter)
    usage = caught.value.usage
    assert usage is not None
    assert usage.attempts == 2
    assert usage.input_tokens > 0
    assert usage.output_tokens > 0


def test_usage_adds_up_both_attempts() -> None:
    once = asyncio.run(LLMClient(FakeAdapter([GOOD])).complete("p", "d", Pet))
    twice = asyncio.run(LLMClient(FakeAdapter([BAD, GOOD])).complete("p", "d", Pet))
    assert twice.usage.input_tokens > once.usage.input_tokens
    assert twice.usage.output_tokens > once.usage.output_tokens


def test_cost_is_tokens_times_the_price_per_million() -> None:
    price = Price(input_per_mtok=0.15, output_per_mtok=0.60)
    assert price.cost(1_000_000, 0) == pytest.approx(0.15)
    assert price.cost(2000, 500) == pytest.approx(0.0006)


def test_an_unexpected_adapter_error_still_gets_the_typed_shape() -> None:
    def broken(_: object) -> str:
        raise RuntimeError("bug in the adapter")

    with pytest.raises(LLMProviderError) as caught:
        complete(FakeAdapter(broken))
    assert "RuntimeError" in caught.value.message
    # The exception's own text stays in the service's log, out of the body
    assert "bug in the adapter" not in caught.value.message
    assert caught.value.usage is not None


def test_only_a_scripted_fake_records_its_calls() -> None:
    adapter = FakeAdapter(lambda _: GOOD)
    asyncio.run(LLMClient(adapter).complete("p", "d", Pet))
    assert adapter.calls == []
