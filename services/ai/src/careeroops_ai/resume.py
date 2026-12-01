"""The tailor-resume task: one job and my confirmed profile in, a resume out (S2).

The model gets what the assess-fit task gets (the job as already read, my
facts with their ids, my skills and target roles) and returns a resume in a
fixed shape: a headline, a summary, one section per past role with bullets
chosen and reworded for this job, my skills in the job's order, and my
education, certifications and languages (decision 012).

A recruiter reads this in my name, so code checks what the prompt asks:
every fact id cited is one I sent; each section is one of my role facts,
every one of them there once; each bullet cites the facts it rests on; no
number or date appears that its facts don't state; skills are mine. An
answer that breaks a rule goes back once with the reason (the client's
retry) and is refused if the model repeats it. My name and contact never
reach the model: NestJS adds them when the resume is shown.
"""

import logging
import re
from functools import cache
from importlib.resources import files
from typing import Literal, Self

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from careeroops_ai.fit import (
    MAX_FACTS,
    AssessFitRequest,
    ProfileFact,
    ProfileSkill,
    TargetRole,
)
from careeroops_ai.fit import (
    user_message as fit_message,
)
from careeroops_ai.llm import Completion, LLMClient, Message
from careeroops_ai.schemas import JobExtraction, Strict

log = logging.getLogger(__name__)

PROMPT_VERSION = "tailor_resume/v1"

OtherKind = Literal["education", "certification", "language"]


@cache
def prompt(version: str = PROMPT_VERSION) -> str:
    task, name = version.split("/")
    return (files("careeroops_ai") / "prompts" / task / f"{name}.md").read_text()


@cache
def prompt_versions() -> list[str]:
    """Every tailor_resume prompt there is a file for, oldest first."""
    folder = files("careeroops_ai") / "prompts" / "tailor_resume"
    names = [
        f.name.removesuffix(".md") for f in folder.iterdir() if f.name.endswith(".md")
    ]
    return [f"tailor_resume/{n}" for n in sorted(names, key=lambda n: int(n[1:]))]


class TailorResumeRequest(Strict):
    """What NestJS sends: the job as read, and my confirmed profile."""

    title: str = Field(min_length=1, max_length=300)
    company: str | None = Field(default=None, max_length=300)
    extraction: JobExtraction
    facts: list[ProfileFact] = Field(max_length=MAX_FACTS)
    skills: list[ProfileSkill] = Field(default_factory=list, max_length=300)
    target_roles: list[TargetRole] = Field(default_factory=list, max_length=20)
    dry_run: bool = False
    # Another prompt than the current one: only the eval sends it
    prompt_version: str | None = Field(default=None, pattern=r"^tailor_resume/v\d+$")

    @field_validator("prompt_version")
    @classmethod
    def known_version(cls, version: str | None) -> str | None:
        if version is not None and version not in prompt_versions():
            raise ValueError(
                f"no prompt {version}; known: {', '.join(prompt_versions())}"
            )
        return version


class ResumeLine(Strict):
    text: str = Field(
        max_length=400,
        description="One line, in the first person "
        "implied (no 'I'), past tense for past work",
    )
    fact_ids: list[int] = Field(
        max_length=8, description="Ids of the profile facts this line rests on"
    )


class ResumeRole(Strict):
    role_fact_id: int = Field(description="The id of the role fact this section is")
    title: str = Field(max_length=160, description="The job title, as the fact says")
    company: str = Field(max_length=160, description="The employer, as the fact says")
    dates: str = Field(max_length=80, description="The dates, as the fact says")
    bullets: list[ResumeLine] = Field(
        max_length=8, description="The work in this role that matters for the job"
    )


class ResumeOther(Strict):
    kind: OtherKind
    text: str = Field(max_length=300, description="As the fact says")
    fact_id: int


class TailoredResume(Strict):
    headline: str = Field(max_length=160, description="The line under the name")
    summary: ResumeLine
    experience: list[ResumeRole] = Field(max_length=15)
    skills: list[str] = Field(
        max_length=40, description="Profile skills, the job's most important first"
    )
    other: list[ResumeOther] = Field(max_length=20)

    @field_validator("skills")
    @classmethod
    def without_level(cls, skills: list[str]) -> list[str]:
        # The Skills line shows each skill with my level ("React (some)"),
        # and the model copies it "as written there" in 1 answer of 3 or so
        # (the resume eval, 1 Dec): the name is the skill, the level isn't
        # for the resume
        # "React" and "React (some)" are one skill: keep the first
        names = [_LEVEL.sub("", s).strip() for s in skills]
        return [
            n
            for i, n in enumerate(names)
            if n.casefold() not in {m.casefold() for m in names[:i]}
        ]

    @model_validator(mode="after")
    def check_grounding(self, info: ValidationInfo) -> Self:
        context = info.context or {}
        facts: dict[int, ProfileFact] | None = context.get("facts")
        skills: set[str] | None = context.get("skills")
        if not self.headline.strip():
            raise ValueError("the headline is empty")
        if not self.summary.text.strip():
            raise ValueError("the summary is empty")
        if facts is None:
            return self

        def check_ids(where: str, ids: list[int]) -> None:
            if len(set(ids)) != len(ids):
                raise ValueError(f"{where} lists a fact id twice")
            unknown = [i for i in ids if i not in facts]
            if unknown:
                # Logged: an invented id is a claim with nothing behind it
                log.warning("Unknown fact ids %s in %s", unknown, where)
                raise ValueError(
                    f"{where} cites fact ids that aren't in the profile: "
                    f"{unknown}. Use only ids from <profile>"
                )

        def check_numbers(where: str, text: str, ids: list[int]) -> None:
            source = " ".join(facts[i].text for i in ids if i in facts)
            invented = numbers(text) - numbers(source)
            if invented:
                raise ValueError(
                    f"{where} has numbers its facts don't state: "
                    f"{', '.join(sorted(invented))}. Use only numbers and dates "
                    "from the facts it cites, or leave them out"
                )

        check_ids("summary", self.summary.fact_ids)
        check_numbers("summary", self.summary.text, self.summary.fact_ids)

        roles = {i for i, f in facts.items() if f.kind == "role"}
        seen: set[int] = set()
        for r, role in enumerate(self.experience):
            where = f"experience.{r}"
            if role.role_fact_id not in roles:
                raise ValueError(
                    f"{where}.role_fact_id {role.role_fact_id} is not a role "
                    "fact: each section is one of the profile's [role] facts"
                )
            if role.role_fact_id in seen:
                raise ValueError(f"{where} repeats role {role.role_fact_id}")
            seen.add(role.role_fact_id)
            check_numbers(
                f"{where}.dates",
                f"{role.title} {role.company} {role.dates}",
                [role.role_fact_id],
            )
            for b, bullet in enumerate(role.bullets):
                at = f"{where}.bullets.{b}"
                if not bullet.text.strip():
                    raise ValueError(f"{at} is empty")
                if not bullet.fact_ids:
                    raise ValueError(f"{at} cites no fact: every bullet needs one")
                check_ids(at, bullet.fact_ids)
                # A bullet may use its role's own fact too (years, scope)
                check_numbers(at, bullet.text, [*bullet.fact_ids, role.role_fact_id])
        left_out = sorted(roles - seen)
        if left_out:
            raise ValueError(
                f"role facts {left_out} have no section: list every role, "
                "newest first, even with no bullet for this job"
            )

        for o, other in enumerate(self.other):
            at = f"other.{o}"
            check_ids(at, [other.fact_id])
            if facts[other.fact_id].kind != other.kind:
                raise ValueError(
                    f"{at} is {other.kind} but fact {other.fact_id} is "
                    f"{facts[other.fact_id].kind}"
                )
            check_numbers(at, other.text, [other.fact_id])

        if skills is not None:
            foreign = [s for s in self.skills if s.casefold() not in skills]
            if foreign:
                raise ValueError(
                    f"skills not in the profile: {foreign}. List only skills "
                    "from the profile's Skills line"
                )
        return self


# A level the Skills line adds after a name
_LEVEL = re.compile(r"\s*\((?:strong|some|learning)\)\s*$", re.IGNORECASE)


# A number as written ("40", "2025", "1.5", "1,200"): its digits only, so
# "1,200" and "1200" are one, and "40 %" is 40
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")


def numbers(text: str) -> set[str]:
    """Every number in a text, as digits ("1,200" is "1200", "1.5" is "15")."""
    return {re.sub(r"[.,]", "", n) for n in _NUMBER.findall(text)}


class TailorResumeResponse(BaseModel):
    # Null on a dry run
    resume: TailoredResume | None
    model: str
    prompt_version: str
    estimated_cost_usd: float
    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: int
    attempts: int


def user_message(request: TailorResumeRequest) -> str:
    """The job and the profile, as assess-fit sends them: the same tags and
    escaping, so both tasks read my facts the same way."""
    return fit_message(
        AssessFitRequest(
            title=request.title,
            company=request.company,
            extraction=request.extraction,
            facts=request.facts,
            skills=request.skills,
            target_roles=request.target_roles,
        )
    )


# A resume runs longer than an assessment: a cautious upper figure
EXPECTED_OUTPUT_TOKENS = 3_000


async def tailor_resume(
    client: LLMClient, request: TailorResumeRequest
) -> TailorResumeResponse:
    message = user_message(request)
    version = request.prompt_version or PROMPT_VERSION
    input_estimate = (len(prompt(version)) + len(message)) // 4
    estimated = client.adapter.price.cost(input_estimate, EXPECTED_OUTPUT_TOKENS)
    if request.dry_run:
        return TailorResumeResponse(
            resume=None,
            model=client.adapter.model,
            prompt_version=version,
            estimated_cost_usd=estimated,
            input_tokens=input_estimate,
            output_tokens=EXPECTED_OUTPUT_TOKENS,
            cost_usd=0,
            latency_ms=0,
            attempts=0,
        )
    result: Completion[TailoredResume] = await client.complete(
        prompt(version),
        message,
        TailoredResume,
        context={
            "facts": {f.id: f for f in request.facts},
            "skills": {s.name.casefold() for s in request.skills},
        },
    )
    return TailorResumeResponse(
        resume=result.data,
        model=result.model,
        prompt_version=version,
        estimated_cost_usd=estimated,
        input_tokens=result.usage.input_tokens,
        output_tokens=result.usage.output_tokens,
        cost_usd=result.usage.cost_usd,
        latency_ms=result.usage.latency_ms,
        attempts=result.usage.attempts,
    )


_FACT_LINE = re.compile(r"^- \[id (\d+)\] \[(\w+)\] (.*)$")


def placeholder_resume(messages: list[Message]) -> str:
    """The fake provider's answer in development: valid, and plainly not a
    tailored resume. Each role fact becomes a section with no bullets, read
    back from the message, so the shape and the checks can be tried offline."""
    message = messages[1]["content"] if len(messages) > 1 else ""
    roles = []
    for line in message.splitlines():
        m = _FACT_LINE.match(line)
        if m and m.group(2) == "role":
            # The fact's own text, its numbers included, cut where a skills
            # list starts
            text = m.group(3).partition(" (skills:")[0]
            roles.append(
                ResumeRole(
                    role_fact_id=int(m.group(1)),
                    title=text[:160],
                    company="",
                    dates="",
                    bullets=[],
                )
            )
    return TailoredResume(
        headline="Placeholder resume",
        summary=ResumeLine(
            text="Placeholder from the fake provider: no model tailored this resume.",
            fact_ids=[],
        ),
        experience=roles,
        skills=[],
        other=[],
    ).model_dump_json()
