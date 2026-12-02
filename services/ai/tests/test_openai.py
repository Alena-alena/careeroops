import asyncio
import json
from types import SimpleNamespace
from typing import Any, cast

import httpx2
import openai
import pytest
from pydantic import ValidationError

from careeroops_ai.app import build_client
from careeroops_ai.extract import placeholder_extraction
from careeroops_ai.llm import LLMClient, LLMInvalidResponse, LLMProviderError
from careeroops_ai.openai_adapter import PRICES, OpenAIAdapter, strict_schema
from careeroops_ai.schemas import JobExtraction
from careeroops_ai.settings import Settings

GOOD = placeholder_extraction([])


def response(
    text: str = GOOD,
    *,
    status: str = "completed",
    input_tokens: int = 2000,
    output_tokens: int = 300,
    cached: int = 0,
    refusal: str | None = None,
    reason: str | None = None,
) -> SimpleNamespace:
    """The parts of an SDK Response the adapter reads."""
    content = [SimpleNamespace(type="refusal", refusal=refusal)] if refusal else []
    return SimpleNamespace(
        status=status,
        output_text=text,
        output=[SimpleNamespace(type="message", content=content)],
        incomplete_details=SimpleNamespace(reason=reason) if reason else None,
        usage=SimpleNamespace(
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            input_tokens_details=SimpleNamespace(cached_tokens=cached),
        ),
    )


class FakeOpenAI:
    """Stands in for openai.AsyncOpenAI: records each create() call and
    answers from a script (an exception in it is raised)."""

    def __init__(self, *answers: Any) -> None:
        self.calls: list[dict[str, Any]] = []
        self.answers = list(answers)
        self.responses = self

    async def create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def adapter(fake: FakeOpenAI, model: str = "gpt-6-luna") -> OpenAIAdapter:
    return OpenAIAdapter(cast(openai.AsyncOpenAI, fake), model=model)


def extract(fake: FakeOpenAI) -> Any:
    return asyncio.run(
        LLMClient(adapter(fake)).complete("Read the job", "<posting>…", JobExtraction)
    )


def test_sends_a_strict_schema_and_reads_the_answer() -> None:
    fake = FakeOpenAI(response(input_tokens=2000, output_tokens=300))
    result = extract(fake)

    assert result.data.role_family == "other_tech"
    assert result.model == "gpt-6-luna"
    call = fake.calls[0]
    assert call["model"] == "gpt-6-luna"
    # The prompt is the instructions, the posting the user's turn
    assert call["instructions"] == "Read the job"
    assert call["input"] == [{"role": "user", "content": "<posting>…"}]
    fmt = call["text"]["format"]
    assert fmt["type"] == "json_schema"
    assert fmt["strict"] is True
    assert fmt["name"] == "JobExtraction"
    assert call["store"] is False
    assert call["reasoning"] == {"effort": "low"}


def test_counts_cost_by_the_model_price_with_cached_input_cheaper() -> None:
    fake = FakeOpenAI(response(input_tokens=2000, output_tokens=300, cached=1000))
    usage = extract(fake).usage
    price = PRICES["gpt-6-luna"]
    assert usage.cost_usd == pytest.approx(
        (1000 * price.input_per_mtok + 1000 * 0.01 + 300 * price.output_per_mtok)
        / 1_000_000
    )
    assert usage.input_tokens == 2000


def test_strict_schema_drops_what_strict_mode_refuses_and_closes_objects() -> None:
    schema = strict_schema(JobExtraction.model_json_schema())
    text = json.dumps(schema)
    assert "maxLength" not in text
    assert "minLength" not in text

    def objects(node: Any) -> list[dict[str, Any]]:
        found = []
        if isinstance(node, dict):
            if node.get("type") == "object" and "properties" in node:
                found.append(node)
            for v in node.values():
                found += objects(v)
        elif isinstance(node, list):
            for v in node:
                found += objects(v)
        return found

    for obj in objects(schema):
        assert obj["additionalProperties"] is False
        assert set(obj["required"]) == set(obj["properties"])
    # The original is left as it was
    assert "maxLength" in json.dumps(JobExtraction.model_json_schema())


def test_an_answer_over_the_dropped_limits_still_fails_pydantic() -> None:
    too_long = json.dumps({**json.loads(GOOD), "summary": "x" * 401})
    fake = FakeOpenAI(response(too_long), response(too_long))
    with pytest.raises(LLMInvalidResponse):
        extract(fake)
    assert len(fake.calls) == 2


def test_a_refusal_is_a_provider_error_that_keeps_its_cost() -> None:
    fake = FakeOpenAI(response("", refusal="I can't help with that"))
    with pytest.raises(LLMProviderError) as caught:
        extract(fake)
    assert "refused" in caught.value.message
    assert caught.value.usage is not None
    assert caught.value.usage.input_tokens == 2000
    assert caught.value.usage.cost_usd > 0
    # Not retried: the same question would get the same refusal
    assert len(fake.calls) == 1


def test_a_cut_off_answer_is_a_provider_error_that_keeps_its_cost() -> None:
    fake = FakeOpenAI(response("{", status="incomplete", reason="max_output_tokens"))
    with pytest.raises(LLMProviderError) as caught:
        extract(fake)
    assert "max_output_tokens" in caught.value.message
    assert caught.value.usage is not None
    assert caught.value.usage.output_tokens == 300


def test_a_failed_response_is_a_provider_error_not_retried() -> None:
    fake = FakeOpenAI(response("", status="failed"))
    with pytest.raises(LLMProviderError) as caught:
        extract(fake)
    assert "failed" in caught.value.message
    assert caught.value.usage is not None
    assert caught.value.usage.input_tokens == 2000
    assert len(fake.calls) == 1


def test_sdk_errors_become_provider_errors_without_their_text() -> None:
    request = httpx2.Request("POST", "https://api.openai.com/v1/responses")
    for err in [
        openai.APIConnectionError(request=request),
        openai.RateLimitError(
            "Rate limit reached for sk-proj-abc123",
            response=httpx2.Response(429, request=request),
            body=None,
        ),
    ]:
        fake = FakeOpenAI(err)
        with pytest.raises(LLMProviderError) as caught:
            extract(fake)
        assert "sk-proj" not in caught.value.message
        assert type(err).__name__ in caught.value.message


def test_a_model_without_a_price_is_refused() -> None:
    with pytest.raises(ValueError, match="No price"):
        adapter(FakeOpenAI(), model="gpt-unknown")


def test_settings_need_a_key_and_a_priced_model_for_openai(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.delenv("AI_OPENAI_API_KEY", raising=False)
    with pytest.raises(ValidationError, match="AI_OPENAI_API_KEY"):
        Settings(_env_file=None)
    monkeypatch.setenv("AI_OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("AI_OPENAI_MODEL", "gpt-unknown")
    with pytest.raises(ValidationError, match="no price"):
        Settings(_env_file=None)
    monkeypatch.setenv("AI_OPENAI_MODEL", "gpt-6-luna")
    settings = Settings(_env_file=None)
    client = build_client(settings)
    assert isinstance(client.adapter, OpenAIAdapter)
    assert client.adapter.model == "gpt-6-luna"
    # The key never shows when the settings are printed
    assert "sk-test" not in repr(settings)


def test_strict_schema_keeps_a_ref_alone() -> None:
    from pydantic import BaseModel, Field

    class Inner(BaseModel):
        text: str = Field(description="kept")

    class Outer(BaseModel):
        inner: Inner = Field(description="beside the $ref: dropped")

    schema = strict_schema(Outer.model_json_schema())
    assert schema["properties"]["inner"] == {"$ref": "#/$defs/Inner"}
    assert schema["$defs"]["Inner"]["properties"]["text"]["description"] == "kept"
