import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from pydantic import ValidationError
from test_resume import CONTEXT, REQUEST

from careeroops_ai.app import app, get_llm_client
from careeroops_ai.fake import FakeAdapter
from careeroops_ai.letter import (
    PARTS,
    PROMPT_VERSION,
    Letter,
    WriteLetterRequest,
    placeholder_letter,
    prompt,
    user_message,
)
from careeroops_ai.llm import LLMClient

EXAMPLE = (
    Path(__file__).parents[3]
    / "apps"
    / "api"
    / "src"
    / "ai"
    / "write-letter.example.json"
)
GOOD_LETTER: dict[str, Any] = json.loads(EXAMPLE.read_text())["letter"]


def letter(**over: Any) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(json.dumps(GOOD_LETTER))
    for key, value in over.items():
        data[key].update(value)
    return data


def check(data: dict[str, Any]) -> Letter:
    return Letter.model_validate(data, context=CONTEXT)


Script = Callable[..., FakeAdapter]


@pytest.fixture
def script() -> Iterator[Script]:
    def use(*answers: str | Exception) -> FakeAdapter:
        fake = FakeAdapter(answers)
        app.dependency_overrides[get_llm_client] = lambda: LLMClient(fake)
        return fake

    yield use
    app.dependency_overrides.clear()


def post(token: str | None, body: object) -> Response:
    headers = {"X-Internal-Token": token} if token else {}
    return TestClient(app).post("/v1/write-letter", json=body, headers=headers)


def test_the_example_passes_the_checks() -> None:
    parsed = check(GOOD_LETTER)
    assert parsed.cover_letter is not None
    assert parsed.cover_letter.fact_ids == [1, 3, 4]


def test_writes_both_texts_with_their_sources_and_cost(
    script: Script, token: str
) -> None:
    fake = script(json.dumps(GOOD_LETTER))
    res = post(token, REQUEST)
    assert res.status_code == 200
    body = res.json()
    assert body["letter"]["experience_summary"]["fact_ids"] == [1, 3, 4]
    assert body["prompt_version"] == PROMPT_VERSION
    # The model saw the facts, the job and the years of experience
    sent = fake.calls[0][1]["content"]
    assert "[id 3] [achievement] Cut the Playwright pipeline" in sent
    assert "Years of experience: 8" in sent
    assert fake.calls[0][0]["content"] == prompt()


def test_a_dry_run_prices_it_with_no_call(script: Script, token: str) -> None:
    fake = script()
    res = post(token, {**REQUEST, "dry_run": True})
    assert res.status_code == 200
    assert res.json()["letter"] is None
    assert res.json()["output_tokens"] > 0
    assert fake.calls == []


def test_a_greeting_is_sent_back_once_and_then_refused(
    script: Script, token: str
) -> None:
    greeted = letter(cover_letter={"text": "Dear Hiring Manager, I lead a team."})
    fake = script(json.dumps(greeted), json.dumps(greeted))
    assert post(token, REQUEST).status_code == 502
    assert len(fake.calls) == 2
    assert "greeting" in fake.calls[1][-1]["content"]


@pytest.mark.parametrize(
    ("over", "message"),
    [
        ({"cover_letter": {"fact_ids": []}}, "cites no fact"),
        ({"cover_letter": {"fact_ids": [42]}}, "aren't in the profile"),
        ({"cover_letter": {"fact_ids": [1, 1]}}, "twice"),
        ({"experience_summary": {"text": "I cut builds by 75%."}}, "75"),
        (
            {"experience_summary": {"text": "Lead with 15 years of experience."}},
            "claims 15 years",
        ),
        ({"cover_letter": {"text": "Hello team! I lead a team."}}, "greeting"),
        ({"cover_letter": {"text": "I lead a team.\n\nBest regards,"}}, "sign-off"),
        (
            {"cover_letter": {"text": "I lead a team.\n\nThank you for your time."}},
            "sign-off",
        ),
        ({"experience_summary": {"text": "I lead **React** work."}}, "markdown"),
        ({"experience_summary": {"text": "- I lead a team."}}, "markdown"),
        ({"experience_summary": {"text": " "}}, "empty"),
        ({"experience_summary": {"text": "I lead a team. " * 110}}, "characters"),
        (
            {
                "experience_summary": {
                    "text": "I lead. I have some experience with React."
                }
            },
            "some experience",
        ),
        ({"cover_letter": {"text": "I am familiar with Docker."}}, "familiar with"),
        ({"experience_summary": {"text": "I know React (some)."}}, "(some)"),
    ],
)
def test_the_checks_refuse_what_a_form_or_the_facts_dont_allow(
    over: dict[str, Any], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        check(letter(**over))


def test_a_role_s_own_dates_are_numbers_it_may_use() -> None:
    # "since 2018" comes from the Getty Images role fact, not a cited one
    check(letter(experience_summary={"text": "I have built React apps since 2018."}))


def test_a_skill_s_or_the_job_s_own_digits_are_not_invented() -> None:
    context = {**CONTEXT, "names": "OAuth 2.0 amCharts 5 Senior Engineer B2B"}
    text = "I built OAuth 2.0 flows and amCharts 5 dashboards for B2B clients."
    Letter.model_validate(letter(experience_summary={"text": text}), context=context)
    with pytest.raises(ValidationError, match="numbers its facts"):
        check(letter(experience_summary={"text": text}))


def test_writes_only_the_parts_asked_for(script: Script, token: str) -> None:
    only = {**GOOD_LETTER, "experience_summary": None}
    fake = script(json.dumps(only))
    res = post(token, {**REQUEST, "parts": ["cover_letter"]})
    assert res.status_code == 200
    assert res.json()["letter"]["experience_summary"] is None
    assert fake.calls[0][1]["content"].endswith("Write: cover_letter")


@pytest.mark.parametrize(
    ("parts", "data", "message"),
    [
        (["cover_letter"], GOOD_LETTER, "wasn't asked for"),
        (PARTS, {**GOOD_LETTER, "cover_letter": None}, "cover_letter is missing"),
    ],
)
def test_the_parts_must_be_the_ones_asked_for(
    parts: list[str], data: dict[str, Any], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        Letter.model_validate(data, context={**CONTEXT, "parts": parts})


def test_a_dry_run_for_one_part_expects_less(script: Script, token: str) -> None:
    script()
    both = post(token, {**REQUEST, "dry_run": True}).json()["output_tokens"]
    one = post(token, {**REQUEST, "dry_run": True, "parts": ["cover_letter"]})
    assert one.json()["output_tokens"] < both


def test_sends_the_posting_escaped_and_cut() -> None:
    posting = "We build <b>AI</b> products. " + "x" * 20_000
    message = user_message(
        WriteLetterRequest.model_validate({**REQUEST, "posting": posting[:20_000]}),
        year=2026,
    )
    assert "<posting>\nWe build &lt;b&gt;AI&lt;/b&gt; products." in message
    assert len(message) < 12_000


def test_sends_the_job_and_profile_as_the_resume_does() -> None:
    message = user_message(WriteLetterRequest.model_validate(REQUEST), year=2026)
    assert "<job>" in message
    assert "Years of experience: 8 with every role" in message


def test_the_placeholder_cites_a_fact_and_passes_the_checks() -> None:
    sent = user_message(WriteLetterRequest.model_validate(REQUEST), year=2026)
    raw = placeholder_letter(
        [{"role": "system", "content": ""}, {"role": "user", "content": sent}]
    )
    parsed = Letter.model_validate_json(raw, context=CONTEXT)
    assert parsed.cover_letter is not None
    assert parsed.cover_letter.fact_ids == [1]
    one = WriteLetterRequest.model_validate(
        {**REQUEST, "parts": ["experience_summary"]}
    )
    raw = placeholder_letter(
        [
            {"role": "system", "content": ""},
            {"role": "user", "content": user_message(one, year=2026)},
        ]
    )
    parsed = Letter.model_validate_json(
        raw, context={**CONTEXT, "parts": ["experience_summary"]}
    )
    assert parsed.cover_letter is None
