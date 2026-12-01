"""The assess-fit task: one job and my confirmed profile in, a verdict out (M7).

The model reads the job as the extract-job task already read it (the
JobExtraction NestJS stored), not the raw posting: the requirements are
listed once, and the call stays short. My profile goes in as the facts I
confirmed, each with its id, the skills with my level, and my target roles.

Every requirement the model says I meet must point at the facts that show
it. Code checks that each id is one I sent: an invented id is a claim with
nothing behind it, so the answer is sent back once with the error (the
client's retry) and refused if the model repeats it. NestJS checks again
before it stores the assessment.
"""

import logging
from functools import cache
from importlib.resources import files
from typing import Literal, Self

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from careeroops_ai.cv import FactKind, SkillLevel
from careeroops_ai.extract import clean
from careeroops_ai.llm import Completion, LLMClient, Message
from careeroops_ai.schemas import JobExtraction, Strict

log = logging.getLogger(__name__)

PROMPT_VERSION = "assess_fit/v1"

Verdict = Literal["ready", "stretch", "not_yet"]
Importance = Literal["must", "nice"]
Status = Literal["met", "partial", "missing"]

MAX_FACTS = 300
MAX_REQUIREMENTS = 50


class ProfileFact(Strict):
    id: int
    kind: FactKind
    text: str = Field(max_length=2_000)
    # A role's project or company, as I describe it (resumes print it as
    # written); empty for other kinds
    about: str = Field(default="", max_length=1_000)
    skills: list[str] = Field(default_factory=list, max_length=30)


class ProfileSkill(Strict):
    name: str = Field(max_length=100)
    level: SkillLevel


class TargetRole(Strict):
    title: str = Field(max_length=200)
    # Free text in the profile (up to 40 characters), not only the levels
    # the page suggests: "Lead" is a level I can type
    level: str | None = Field(default=None, max_length=40)


class AssessFitRequest(Strict):
    """What NestJS sends: the job as read, and my confirmed profile."""

    title: str = Field(min_length=1, max_length=300)
    company: str | None = Field(default=None, max_length=300)
    extraction: JobExtraction
    facts: list[ProfileFact] = Field(max_length=MAX_FACTS)
    skills: list[ProfileSkill] = Field(default_factory=list, max_length=300)
    target_roles: list[TargetRole] = Field(default_factory=list, max_length=20)
    # Say what the call would cost, without it
    dry_run: bool = False
    # Another version of the prompt than the current one: only the eval
    # sends it, to compare versions on the jobs I rated. Left out: the
    # current one (PROMPT_VERSION), as the API always assesses
    prompt_version: str | None = Field(default=None, pattern=r"^assess_fit/v\d+$")

    @field_validator("prompt_version")
    @classmethod
    def known_version(cls, version: str | None) -> str | None:
        if version is not None and version not in prompt_versions():
            raise ValueError(
                f"no prompt {version}; known: {', '.join(prompt_versions())}"
            )
        return version


class Requirement(Strict):
    requirement: str = Field(
        max_length=200,
        description="One requirement of the job, short: a must-have or "
        'nice-to-have skill group ("React or Vue"), the level, or the role',
    )
    importance: Importance
    status: Status
    fact_ids: list[int] = Field(
        max_length=8,
        description="Ids of the profile facts that show it. At least one when "
        "met; none when missing",
    )
    note: str = Field(max_length=300, description="One sentence: why this status")


class FitAssessment(Strict):
    verdict: Verdict
    summary: str = Field(max_length=500, description="Two or three sentences")
    requirements: list[Requirement] = Field(max_length=MAX_REQUIREMENTS)

    @model_validator(mode="after")
    def check_evidence(self, info: ValidationInfo) -> Self:
        if not self.summary.strip():
            raise ValueError("the summary is empty")
        context = info.context or {}
        known: set[int] | None = context.get("fact_ids")
        if context.get("must_have", 0) and not any(
            r.importance == "must" for r in self.requirements
        ):
            raise ValueError("the job has must-haves: list each one as a requirement")
        for i, req in enumerate(self.requirements):
            if not req.requirement.strip():
                raise ValueError(f"requirements.{i} has no text")
            if len(set(req.fact_ids)) != len(req.fact_ids):
                raise ValueError(f"requirements.{i} lists a fact id twice")
            if req.status == "met" and not req.fact_ids:
                raise ValueError(f"requirements.{i} is met but cites no fact")
            if req.status == "missing" and req.fact_ids:
                raise ValueError(f"requirements.{i} is missing but cites facts")
            if known is not None:
                unknown = [f for f in req.fact_ids if f not in known]
                if unknown:
                    # Logged: an invented id is the model making up evidence,
                    # worth seeing even when the retry fixes it
                    log.warning("Unknown fact ids %s in requirements.%d", unknown, i)
                    raise ValueError(
                        f"requirements.{i} cites fact ids that aren't in the "
                        f"profile: {unknown}. Use only ids from <profile>"
                    )
        return self


def coverage(assessment: FitAssessment) -> float | None:
    """How much of the must-haves I cover: met counts 1, partial a half.
    The level is one of them when the job states it (the prompt lists it
    as a "must"), so a level above mine lowers coverage too.
    Counted by code from the model's list, so the card's number and the
    list behind it never disagree. None when the job lists no must-have."""
    must = [r for r in assessment.requirements if r.importance == "must"]
    if not must:
        return None
    score = sum(
        1 if r.status == "met" else 0.5 if r.status == "partial" else 0 for r in must
    )
    return round(score / len(must), 2)


class AssessFitResponse(BaseModel):
    # Null on a dry run
    assessment: FitAssessment | None
    coverage: float | None
    model: str
    prompt_version: str
    # One attempt with a typical answer: shown before I spend
    estimated_cost_usd: float
    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: int
    attempts: int


@cache
def prompt(version: str = PROMPT_VERSION) -> str:
    task, name = version.split("/")
    return (files("careeroops_ai") / "prompts" / task / f"{name}.md").read_text()


@cache
def prompt_versions() -> list[str]:
    """Every assess_fit prompt there is a file for, oldest first."""
    folder = files("careeroops_ai") / "prompts" / "assess_fit"
    names = [
        f.name.removesuffix(".md") for f in folder.iterdir() if f.name.endswith(".md")
    ]
    return [f"assess_fit/{n}" for n in sorted(names, key=lambda n: int(n[1:]))]


def groups(skill_groups: list[list[str]]) -> str:
    """Skill groups one per line, alternatives joined: "- React or Vue"."""
    return "\n".join(f"- {clean(' or '.join(g))}" for g in skill_groups) or "(none)"


def user_message(request: AssessFitRequest) -> str:
    """The job and the profile, both escaped: the job is a stranger's text,
    and my profile is typed freely (or accepted from a CV)."""
    job = request.extraction
    facts = (
        "\n".join(
            f"- [id {f.id}] [{f.kind}] {clean(f.text)}"
            + (f" (skills: {clean(', '.join(f.skills))})" if f.skills else "")
            # On its own line, so a fact line stays one fact
            + (
                f"\n  About the project: {clean(' '.join(f.about.split()))}"
                if f.about.strip()
                else ""
            )
            for f in request.facts
        )
        or "(none)"
    )
    skills = (
        ", ".join(f"{clean(s.name)} ({s.level})" for s in request.skills) or "(none)"
    )
    roles = (
        ", ".join(
            clean(r.title) + (f" ({r.level})" if r.level else "")
            for r in request.target_roles
        )
        or "(none)"
    )
    return (
        "<job>\n"
        f"Title: {clean(request.title)}\n"
        f"Company: {clean(request.company or 'not given')}\n"
        f"Role family: {job.role_family}\n"
        f"Level: {', '.join(job.level)}\n"
        f"Summary: {clean(job.summary)}\n"
        f"Must have:\n{groups(job.must_have)}\n"
        f"Nice to have:\n{groups(job.nice_to_have)}\n"
        "</job>\n\n"
        "<profile>\n"
        f"Facts:\n{facts}\n\n"
        f"Skills: {skills}\n"
        f"Target roles: {roles}\n"
        "</profile>"
    )


# Live answers ran 1 400 to 1 750 tokens: a cautious upper figure
EXPECTED_OUTPUT_TOKENS = 2_000


def estimate(
    client: LLMClient, message: str, version: str = PROMPT_VERSION
) -> tuple[int, float]:
    input_tokens = (len(prompt(version)) + len(message)) // 4
    return input_tokens, client.adapter.price.cost(input_tokens, EXPECTED_OUTPUT_TOKENS)


async def assess_fit(client: LLMClient, request: AssessFitRequest) -> AssessFitResponse:
    message = user_message(request)
    version = request.prompt_version or PROMPT_VERSION
    input_estimate, estimated = estimate(client, message, version)
    if request.dry_run:
        return AssessFitResponse(
            assessment=None,
            coverage=None,
            model=client.adapter.model,
            prompt_version=version,
            estimated_cost_usd=estimated,
            input_tokens=input_estimate,
            output_tokens=EXPECTED_OUTPUT_TOKENS,
            cost_usd=0,
            latency_ms=0,
            attempts=0,
        )
    result: Completion[FitAssessment] = await client.complete(
        prompt(version),
        message,
        FitAssessment,
        context={
            "fact_ids": {f.id for f in request.facts},
            "must_have": len(request.extraction.must_have),
        },
    )
    return AssessFitResponse(
        assessment=result.data,
        coverage=coverage(result.data),
        model=result.model,
        prompt_version=version,
        estimated_cost_usd=estimated,
        input_tokens=result.usage.input_tokens,
        output_tokens=result.usage.output_tokens,
        cost_usd=result.usage.cost_usd,
        latency_ms=result.usage.latency_ms,
        attempts=result.usage.attempts,
    )


def placeholder_assessment(messages: list[Message]) -> str:
    """The fake provider's answer in development: valid, cites no fact, and
    plainly not an assessment, so nobody reads it as one. Each must-have of
    the job is listed as missing, read back from the message."""
    message = messages[1]["content"] if len(messages) > 1 else ""
    musts = message.partition("Must have:\n")[2].partition("\nNice to have:")[0]
    names = [line[2:] for line in musts.splitlines() if line.startswith("- ")]
    return FitAssessment(
        verdict="not_yet",
        summary="Placeholder from the fake provider: no model assessed this job.",
        requirements=[
            Requirement(
                requirement=name[:200],
                importance="must",
                status="missing",
                fact_ids=[],
                note="Placeholder: not assessed.",
            )
            for name in names[:MAX_REQUIREMENTS]
        ],
    ).model_dump_json()
