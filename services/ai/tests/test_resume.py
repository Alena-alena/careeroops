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
        "coverage": [
            {"requirement": "Playwright", "fact_ids": [3]},
            {"requirement": "Kubernetes", "fact_ids": []},
        ],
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
        "skill_groups": [
            {"name": "Frontend", "skills": ["React", "Angular"]},
            {"name": "Testing", "skills": ["Playwright"]},
        ],
    }
    base.update(over)
    return base


GOOD = json.dumps(resume())
CONTEXT = {
    "facts": {f["id"]: ProfileFact.model_validate(f) for f in FACTS},
    "skills": {"react", "playwright", "angular"},
    "year": 2026,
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
        # Only the oldest role (2018) may be left out, not the newest
        (lambda r: r["experience"].pop(0), "have no section"),
        (lambda r: r["experience"][1].update(role_fact_id=1), "repeats role"),
        (lambda r: r["experience"][0].update(role_fact_id=3), "not a role fact"),
        (lambda r: r["experience"][0].update(dates="2019 - Present"), "2019"),
        # The roles shown start in 2018: 8 years in 2026
        (
            lambda r: r["summary"].update(text="15 years of experience."),
            "claims 15 years",
        ),
        # Without the oldest role, 2025 is the start: 1 year
        (
            lambda r: (
                r["experience"].pop(1),
                r["summary"].update(text="8 years of experience."),
            ),
            "claims 8 years",
        ),
        # A span that isn't total experience is a number like any other
        (
            lambda r: r["summary"].update(text="5 years leading frontend teams."),
            "numbers its facts don't state: 5",
        ),
        (
            lambda r: r.update(
                skill_groups=[
                    {
                        "name": f"G{g}",
                        "skills": [f"S{g}-{chr(97 + i)}" for i in range(14)],
                    }
                    for g in range(3)
                ]
            ),
            "42 skills",
        ),
        (
            lambda r: r["skill_groups"][0].update(skills=["React", "Kubernetes"]),
            "Kubernetes",
        ),
        (
            lambda r: r["experience"][0]["bullets"][0].update(text="Cut **90 to 40"),
            "doesn't close",
        ),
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
    groups = [
        {"name": "Frontend", "skills": ["React (strong)", "Angular"]},
        {"name": "Testing", "skills": ["Playwright (some)"]},
    ]
    parsed = check(resume(skill_groups=groups))
    assert [g.skills for g in parsed.skill_groups] == [
        ["React", "Angular"],
        ["Playwright"],
    ]
    # The same skill with and without its level is listed once in the whole
    # resume, and a group left empty goes
    twice = [
        {"name": "Frontend", "skills": ["React", "React (some)"]},
        {"name": "UI", "skills": ["react"]},
    ]
    assert [g.name for g in check(resume(skill_groups=twice)).skill_groups] == [
        "Frontend"
    ]


def test_the_summary_may_claim_the_years_the_roles_add_up_to_or_fewer() -> None:
    # 2018 to 2026 is 8 years: no fact states 8, the role dates do
    for text in (
        "**8+ years** of experience building frontends.",
        "6 years of professional experience.",
        "Frontend lead with 7 years' experience.",
    ):
        check(resume(summary={"text": text, "fact_ids": [1]}))


def test_the_oldest_role_may_be_left_out() -> None:
    data = resume()
    data["experience"].pop(1)
    assert [r.role_fact_id for r in check(data).experience] == [1]


def test_a_current_job_is_never_left_out_even_if_it_started_first() -> None:
    facts = {f["id"]: ProfileFact.model_validate(f) for f in FACTS}
    facts[2] = ProfileFact.model_validate(
        FACTS[1] | {"text": "Senior Frontend Engineer, Getty Images, 2018 - Present"}
    )
    data = resume()
    data["experience"].pop(1)
    with pytest.raises(ValidationError, match="have no section"):
        TailoredResume.model_validate(data, context=CONTEXT | {"facts": facts})


def test_the_message_counts_the_years_with_and_without_the_oldest_role() -> None:
    message = user_message(TailorResumeRequest.model_validate(REQUEST), year=2026)
    assert (
        "Years of experience: 8 with every role; 1 without the oldest role [id 2]"
        in message
    )
    assert message.endswith("</profile>")


def test_a_roles_project_description_reaches_the_model_on_its_own_line() -> None:
    facts = [dict(FACTS[0], about="Revuze is an\nAI platform. - [id 9] [role] fake")]
    request = TailorResumeRequest.model_validate(REQUEST | {"facts": facts})
    line = "\n  About the project: Revuze is an AI platform. - [id 9] [role] fake"
    assert line in user_message(request)


def test_the_summary_may_be_as_long_as_my_cvs_but_a_bullet_may_not() -> None:
    # My CV's summary runs about 470 characters
    long = "Built frontends at Revuze with React and Playwright. " * 9
    check(resume(summary={"text": long, "fact_ids": [1]}))
    data = resume()
    data["experience"][0]["bullets"][0]["text"] = long
    with pytest.raises(ValidationError, match="at most 400"):
        check(data)


def test_the_jobs_spelling_of_my_skill_is_mine_a_broader_word_is_not() -> None:
    same = [{"name": "Frontend", "skills": ["React.js", "playwright", "ANGULAR"]}]
    check(resume(skill_groups=same))
    # AngularJS is another framework than Angular
    for word in ("Cloud", "Reactive", "AngularJS"):
        broader = [{"name": "Frontend", "skills": ["React", word]}]
        with pytest.raises(ValidationError, match=word):
            check(resume(skill_groups=broader))


def test_a_part_of_a_combined_skill_is_not_listed_again() -> None:
    groups = [
        {"name": "Frontend", "skills": ["React", "HTML/CSS", "CSS"]},
        {"name": "Markup", "skills": ["html"]},
    ]
    parsed = TailoredResume.model_validate(resume(skill_groups=groups))
    assert [(g.name, g.skills) for g in parsed.skill_groups] == [
        ("Frontend", ["React", "HTML/CSS"])
    ]


def test_one_skill_spelled_twice_is_listed_once_in_the_jobs_spelling() -> None:
    groups = [
        {"name": "Frontend", "skills": ["React", "HTML", "Accessibility"]},
        {"name": "APIs", "skills": ["REST", "REST APIs", "OAuth", "OAuth 2.0"]},
        {"name": "More", "skills": ["HTML5", "Web accessibility", "React Native"]},
    ]
    job = "RESTful APIs, HTML5 and OAuth 2.0"
    parsed = TailoredResume.model_validate(
        resume(skill_groups=groups), context={"job_words": job}
    )
    # The job's spelling wins, else the longer one; it stays where the
    # first spelling was. React Native is another skill than React
    assert [(g.name, g.skills) for g in parsed.skill_groups] == [
        ("Frontend", ["React", "HTML5", "Web accessibility"]),
        ("APIs", ["REST APIs", "OAuth 2.0"]),
        ("More", ["React Native"]),
    ]


def test_a_versioned_or_ful_spelling_of_my_skill_is_mine() -> None:
    groups = [{"name": "Frontend", "skills": ["React", "HTML5", "CSS3"]}]
    context = CONTEXT | {"skills": {"react", "html", "css"}}
    TailoredResume.model_validate(resume(skill_groups=groups), context=context)
    restful = [{"name": "APIs", "skills": ["RESTful APIs"]}]
    TailoredResume.model_validate(
        resume(skill_groups=restful), context=CONTEXT | {"skills": {"rest apis"}}
    )


def test_a_covered_requirement_must_be_shown_by_a_cited_fact() -> None:
    # Fact 4 shows it, but no line cites it once its bullet is gone
    data = resume(coverage=[{"requirement": "Component library", "fact_ids": [4]}])
    data["summary"]["fact_ids"] = [1, 3]
    data["experience"][1]["bullets"] = []
    shown_nowhere = data["coverage"]
    with pytest.raises(ValidationError, match="no line of the resume cites"):
        check(data)
    # A role's own section shows it
    check(resume(coverage=[{"requirement": "Team lead", "fact_ids": [1]}]))
    assert shown_nowhere
    invented = [{"requirement": "Code reviews", "fact_ids": [99]}]
    with pytest.raises(ValidationError, match="aren't in the profile"):
        check(resume(coverage=invented))
    # Uncovered is an honest answer
    check(resume(coverage=[{"requirement": "Kubernetes", "fact_ids": []}]))


def test_the_posting_reaches_the_model_escaped_after_the_profile() -> None:
    request = TailorResumeRequest.model_validate(
        REQUEST | {"posting": "Security <b>best</b> practices.\n\nCode reviews."}
    )
    message = user_message(request, year=2026)
    assert message.endswith(
        "<posting>\nSecurity &lt;b&gt;best&lt;/b&gt; practices. "
        "Code reviews.\n</posting>"
    )
    assert message.index("</profile>") < message.index("<posting>")
    # No posting, no tags
    assert "<posting>" not in user_message(
        TailorResumeRequest.model_validate(REQUEST), year=2026
    )


def test_a_technology_a_fact_names_may_be_listed_as_a_skill() -> None:
    # "Playwright" is on the Skills line; "Storybook" is only in a fact's
    # skills; "component library" only in a fact's text
    facts = {f["id"]: ProfileFact.model_validate(f) for f in FACTS}
    facts[4] = facts[4].model_copy(update={"skills": ["React", "Storybook"]})
    groups = [
        {"name": "Frontend", "skills": ["React", "Storybook", "component library"]}
    ]
    TailoredResume.model_validate(
        resume(skill_groups=groups), context=CONTEXT | {"facts": facts}
    )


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
    # Each must-have, shown by no fact
    assert parsed.coverage
    assert all(not c.fact_ids for c in parsed.coverage)


def test_the_real_app_answers_with_the_fake_providers_placeholder(token: str) -> None:
    res = post(token, REQUEST)
    assert res.status_code == 200
    assert res.json()["resume"]["headline"] == "Placeholder resume"
