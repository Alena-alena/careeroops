import json
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from pydantic import ValidationError

from careeroops_ai.app import app, get_llm_client
from careeroops_ai.fake import FakeAdapter
from careeroops_ai.fit import ProfileFact
from careeroops_ai.llm import LLMClient
from careeroops_ai.resume import (
    PROMPT_VERSION,
    TailoredResume,
    TailorResumeRequest,
    numbers,
    placeholder_resume,
    prompt,
    prompt_versions,
    user_message,
)

FACTS = [
    {
        "id": 1,
        "kind": "role",
        "text": "Frontend Team Lead, Revuze, March 2025 - Present",
        "skills": ["Angular"],
    },
    {
        "id": 2,
        "kind": "role",
        "text": "Senior Frontend Engineer, Getty Images, 2018 - 2025",
        "skills": ["React"],
    },
    {
        "id": 3,
        "kind": "achievement",
        "text": "Cut the Playwright pipeline at Revuze from 90 to 40 minutes",
        "skills": ["Playwright"],
    },
    {
        "id": 4,
        "kind": "project",
        "text": "Built a shared component library in React at Getty Images",
        "skills": ["React"],
    },
    {"id": 5, "kind": "education", "text": "MSc Computer Science, 2012", "skills": []},
]

REQUEST: dict[str, Any] = {
    "title": "Senior Frontend Engineer",
    "company": "Acme",
    "extraction": {
        "role_family": "frontend",
        "level": ["senior"],
        "work_mode": "remote",
        "allowed_countries": [],
        "allowed_regions": ["EU"],
        "salary": None,
        "must_have": [["React"], ["Playwright"]],
        "nice_to_have": [],
        "summary": "Senior frontend role.",
    },
    "facts": FACTS,
    "skills": [
        {"name": "React", "level": "strong"},
        {"name": "Playwright", "level": "strong"},
        {"name": "Angular", "level": "strong"},
    ],
    "target_roles": [{"title": "Frontend Engineer", "level": "Senior"}],
}


def resume(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "headline": "Senior Frontend Engineer",
        "summary": {
            "text": "Frontend lead who builds React libraries and fast test pipelines.",
            "fact_ids": [1, 3, 4],
        },
        "experience": [
            {
                "role_fact_id": 1,
                "title": "Frontend Team Lead",
                "company": "Revuze",
                "dates": "March 2025 - Present",
                "bullets": [
                    {
                        "text": "Cut the Playwright pipeline from 90 to 40 minutes.",
                        "fact_ids": [3],
                    }
                ],
            },
            {
                "role_fact_id": 2,
                "title": "Senior Frontend Engineer",
                "company": "Getty Images",
                "dates": "2018 - 2025",
                "bullets": [
                    {"text": "Built a shared React component library.", "fact_ids": [4]}
                ],
            },
        ],
        "skills": ["React", "Playwright", "Angular"],
        "other": [
            {"kind": "education", "text": "MSc Computer Science, 2012", "fact_id": 5}
        ],
    }
    base.update(over)
    return base


GOOD = json.dumps(resume())
CONTEXT = {
    "facts": {f["id"]: ProfileFact.model_validate(f) for f in FACTS},
    "skills": {"react", "playwright", "angular"},
}


def check(data: dict[str, Any]) -> TailoredResume:
    return TailoredResume.model_validate(data, context=CONTEXT)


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
    return TestClient(app).post("/v1/tailor-resume", json=body, headers=headers)


def test_tailors_a_resume_with_its_sources_and_cost(script: Script, token: str) -> None:
    fake = script(GOOD)
    res = post(token, REQUEST)
    assert res.status_code == 200
    body = res.json()
    assert body["resume"]["experience"][0]["bullets"][0]["fact_ids"] == [3]
    assert body["prompt_version"] == PROMPT_VERSION
    assert body["attempts"] == 1
    # The model saw the facts with their ids
    sent = fake.calls[0][1]["content"]
    assert "[id 3] [achievement] Cut the Playwright pipeline" in sent


def test_an_invented_number_is_sent_back_once_and_then_refused(
    script: Script, token: str
) -> None:
    lie = resume()
    lie["experience"][0]["bullets"][0]["text"] = "Cut the pipeline by 75%."
    fake = script(json.dumps(lie), json.dumps(lie))
    res = post(token, REQUEST)
    assert res.status_code == 502
    assert len(fake.calls) == 2
    # The retry told the model what was wrong
    assert "75" in fake.calls[1][-1]["content"]


def test_the_retry_can_fix_it(script: Script, token: str) -> None:
    lie = resume()
    lie["experience"][0]["bullets"][0]["fact_ids"] = [99]
    script(json.dumps(lie), GOOD)
    res = post(token, REQUEST)
    assert res.status_code == 200
    assert res.json()["attempts"] == 2


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (
            lambda r: r["experience"][0]["bullets"][0].update(fact_ids=[]),
            "cites no fact",
        ),
        (
            lambda r: r["experience"][0]["bullets"][0].update(fact_ids=[42]),
            "aren't in the profile",
        ),
        (lambda r: r["experience"].pop(1), "have no section"),
        (lambda r: r["experience"][1].update(role_fact_id=1), "repeats role"),
        (lambda r: r["experience"][0].update(role_fact_id=3), "not a role fact"),
        (lambda r: r["experience"][0].update(dates="2019 - Present"), "2019"),
        (lambda r: r["summary"].update(text="15 years building frontends."), "15"),
        (lambda r: r.update(skills=["React", "Kubernetes"]), "Kubernetes"),
        (lambda r: r["other"][0].update(kind="certification"), "is education"),
        (lambda r: r.update(headline=" "), "headline"),
    ],
)
def test_the_checks_refuse_what_the_facts_dont_support(
    change: Callable[[dict[str, Any]], object], message: str
) -> None:
    data = resume()
    change(data)
    with pytest.raises(ValidationError, match=message):
        check(data)


def test_a_skill_copied_with_its_level_is_the_skill() -> None:
    # The Skills line reads "React (strong), Playwright (some)": copied as
    # written, it is still my skill, stored without the level
    parsed = check(resume(skills=["React (strong)", "Playwright (some)", "Angular"]))
    assert parsed.skills == ["React", "Playwright", "Angular"]
    # The same skill with and without its level is listed once
    assert check(resume(skills=["React", "React (some)", "react"])).skills == ["React"]


def test_numbers_written_differently_are_the_same() -> None:
    assert numbers("1,200 users, 40 % faster, in 2025") == {"1200", "40", "2025"}
    # The good resume passes as it is
    check(resume())


def test_a_dry_run_says_the_cost_and_calls_no_model(script: Script, token: str) -> None:
    fake = script()
    res = post(token, REQUEST | {"dry_run": True})
    assert res.status_code == 200
    assert res.json()["resume"] is None
    # The fake provider costs nothing; the estimate still counts the tokens
    assert res.json()["input_tokens"] > 0
    assert fake.calls == []


def test_a_chosen_prompt_version_tailors_with_that_prompt(
    script: Script, token: str
) -> None:
    version = prompt_versions()[0]
    fake = script(GOOD)
    res = post(token, REQUEST | {"prompt_version": version})
    assert res.json()["prompt_version"] == version
    assert fake.calls[0][0]["content"] == prompt(version)


@pytest.mark.parametrize(
    "version", ["tailor_resume/v99", "assess_fit/v1", "../../secrets"]
)
def test_an_unknown_prompt_version_is_422_without_a_model_call(
    script: Script, token: str, version: str
) -> None:
    fake = script()
    assert post(token, REQUEST | {"prompt_version": version}).status_code == 422
    assert fake.calls == []


def test_tailoring_needs_the_token(script: Script) -> None:
    script(GOOD)
    assert post(None, REQUEST).status_code == 401


def test_the_placeholder_is_a_valid_resume_with_every_role() -> None:
    message = user_message(TailorResumeRequest.model_validate(REQUEST))
    data = json.loads(
        placeholder_resume(
            [{"role": "system", "content": ""}, {"role": "user", "content": message}]
        )
    )
    parsed = TailoredResume.model_validate(data, context=CONTEXT)
    assert [r.role_fact_id for r in parsed.experience] == [1, 2]


def test_the_real_app_answers_with_the_fake_providers_placeholder(token: str) -> None:
    res = post(token, REQUEST)
    assert res.status_code == 200
    assert res.json()["resume"]["headline"] == "Placeholder resume"
