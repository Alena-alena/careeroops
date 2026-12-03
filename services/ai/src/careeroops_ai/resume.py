"""The tailor-resume task: one job and my confirmed profile in, a resume out (S2).

The model gets what the assess-fit task gets (the job as already read, my
facts with their ids, my skills and target roles) and returns the parts of
my resume that change with the job, laid out as my own CV is: a headline, a
summary, my skills in groups, and one section per past role with bullets
chosen and reworded for this job (decision 012). The rest never changes and
never comes from the model: my name and contact, each project's
description and my education are put in by NestJS as I wrote them.

A recruiter reads this in my name, so code checks what the prompt asks:
every fact id cited is one I sent; each section is one of my role facts,
every one of them there once, except that my oldest role may be left out;
each bullet cites the facts it rests on; no number or date appears that its
facts don't state, and the years of experience the summary claims are no
more than the roles shown add up to; skills are mine. An answer that breaks
a rule goes back once with the reason (the client's retry) and is refused if
the model repeats it.
"""

import logging
import re
from datetime import date
from functools import cache
from importlib.resources import files
from typing import Self

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from careeroops_ai.extract import clean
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

PROMPT_VERSION = "tailor_resume/v4"
# Skills in all groups together: the prompt asks for 30; the stored resume
# holds 60 (resume-content.ts)
MAX_SKILLS = 40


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
    # The posting as published: its responsibilities ("security", "code
    # reviews") are what the reading above leaves out (prompt v4)
    posting: str | None = Field(default=None, max_length=20_000)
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
        "implied (no 'I'), past tense for past work; **bold** marks the "
        "job's key words",
    )
    fact_ids: list[int] = Field(
        max_length=8, description="Ids of the profile facts this line rests on"
    )


class SummaryLine(ResumeLine):
    # Three or four sentences, as my CV's summary (about 470 characters):
    # longer than a bullet. The prompt asks for at most 600
    text: str = Field(
        max_length=800,
        description="Three or four sentences, at most 600 characters; "
        "**bold** marks the job's key words",
    )


class ResumeRole(Strict):
    role_fact_id: int = Field(description="The id of the role fact this section is")
    title: str = Field(max_length=160, description="The job title, as the fact says")
    company: str = Field(max_length=160, description="The employer, as the fact says")
    dates: str = Field(max_length=80, description="The dates, as the fact says")
    bullets: list[ResumeLine] = Field(
        max_length=8, description="The work in this role that matters for the job"
    )


class SkillGroup(Strict):
    name: str = Field(
        max_length=40, description='"Frontend", "Backend", "AI", "Tooling"…'
    )
    skills: list[str] = Field(
        max_length=15, description="Profile skills, the job's most important first"
    )


class Requirement(Strict):
    requirement: str = Field(
        max_length=200, description="What the job asks, in the posting's words"
    )
    fact_ids: list[int] = Field(
        max_length=6,
        description="The facts the resume shows it with; empty when none does",
    )


class TailoredResume(Strict):
    # First: the model lists what the job asks before it writes (prompt v4)
    coverage: list[Requirement] = Field(max_length=15)
    headline: str = Field(max_length=160, description="The line under the name")
    summary: SummaryLine
    skill_groups: list[SkillGroup] = Field(max_length=8)
    experience: list[ResumeRole] = Field(max_length=15)

    @field_validator("skill_groups", mode="after")
    @classmethod
    def without_level(
        cls, groups: list[SkillGroup], info: ValidationInfo
    ) -> list[SkillGroup]:
        # The Skills line shows each skill with my level ("React (some)"),
        # and the model copies it "as written there" in 1 answer of 3 or so
        # (the resume eval, 1 Dec): the name is the skill, the level isn't
        # for the resume. "React" and "React (some)" are one skill, listed
        # once in the whole resume: the first time. A group left with none
        # is dropped
        seen: set[str] = set()
        out: list[SkillGroup] = []
        for group in groups:
            names: list[str] = []
            for skill in group.skills:
                name = _LEVEL.sub("", skill).strip()
                if name and name.casefold() not in seen:
                    seen.add(name.casefold())
                    names.append(name)
            if names and group.name.strip():
                out.append(SkillGroup(name=group.name.strip(), skills=names))
        # "HTML/CSS" already says "CSS": a part of a combined skill listed
        # on its own is a near-duplicate, and goes
        parts = {
            p.strip().casefold()
            for g in out
            for s in g.skills
            if "/" in s
            for p in s.split("/")
        }
        out = [
            SkillGroup(
                name=g.name,
                skills=[s for s in g.skills if "/" in s or s.casefold() not in parts],
            )
            for g in out
        ]
        out = [g for g in out if g.skills]
        return _one_spelling(out, (info.context or {}).get("job_words") or "")

    @model_validator(mode="after")
    def check_grounding(self, info: ValidationInfo) -> Self:
        context = info.context or {}
        facts: dict[int, ProfileFact] | None = context.get("facts")
        skills: set[str] | None = context.get("skills")
        year: int = context.get("year") or date.today().year
        if not self.headline.strip():
            raise ValueError("the headline is empty")
        if not self.summary.text.strip():
            raise ValueError("the summary is empty")
        lines = [("summary", self.summary.text)] + [
            (f"experience.{r}.bullets.{b}", bullet.text)
            for r, role in enumerate(self.experience)
            for b, bullet in enumerate(role.bullets)
        ]
        for where, text in lines:
            if text.count("**") % 2:
                raise ValueError(
                    f"{where} opens a **bold** it doesn't close: mark a key "
                    "word as **word**"
                )
        if facts is None:
            return self

        # A role's own section shows it too ("Frontend Team Lead" for
        # "team leadership")
        cited_ids = {
            *self.summary.fact_ids,
            *(r.role_fact_id for r in self.experience),
            *(i for r in self.experience for b in r.bullets for i in b.fact_ids),
        }
        for n, req in enumerate(self.coverage):
            if not req.requirement.strip():
                raise ValueError(f"coverage.{n} names no requirement")
            unknown = [i for i in req.fact_ids if i not in facts]
            if unknown:
                raise ValueError(
                    f"coverage.{n} cites fact ids that aren't in the profile: "
                    f"{unknown}. Use only ids from <profile>"
                )
            unshown = [i for i in req.fact_ids if i not in cited_ids]
            if unshown:
                raise ValueError(
                    f'coverage.{n} says "{req.requirement}" is shown by facts '
                    f"{unshown}, but no line of the resume cites them: show it "
                    "in a bullet or the summary, or leave those ids out"
                )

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

        def check_numbers(
            where: str,
            text: str,
            ids: list[int],
            years: frozenset[str] | set[str] = frozenset(),
        ) -> None:
            source = " ".join(facts[i].text for i in ids if i in facts)
            invented = numbers(text) - numbers(source) - years
            if invented:
                raise ValueError(
                    f"{where} has numbers its facts don't state: "
                    f"{', '.join(sorted(invented))}. Use only numbers and dates "
                    "from the facts it cites, or leave them out"
                )

        roles = {i for i, f in facts.items() if f.kind == "role"}
        shown = {r.role_fact_id for r in self.experience} & roles
        # "10 years of experience": a number no fact states, so it is
        # checked against the roles shown instead. Fewer is true too; more
        # than the oldest role shown allows is not
        most = experience_years(facts, shown, year)
        claimed = years_claimed(self.summary.text)
        too_many = sorted(n for n in claimed if most is None or n > most)
        if too_many:
            raise ValueError(
                f"the summary claims {too_many[0]} years of experience, but "
                f"the roles in the resume add up to {most or 0}: state at "
                "most that, or keep the oldest role"
            )
        check_ids("summary", self.summary.fact_ids)
        check_numbers(
            "summary",
            self.summary.text,
            self.summary.fact_ids,
            {str(n) for n in claimed},
        )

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
        left_out = sorted(roles - seen - {oldest_role(facts)})
        if left_out:
            raise ValueError(
                f"role facts {left_out} have no section: list every role, "
                "newest first, even with no bullet for this job; only the "
                "oldest may be left out"
            )

        listed = [s for g in self.skill_groups for s in g.skills]
        if len(listed) > MAX_SKILLS:
            raise ValueError(
                f"the skill groups list {len(listed)} skills: keep the "
                f"{MAX_SKILLS} that matter most for this job"
            )
        if skills is not None:
            # A technology a fact names counts too: "AngularJS" from
            # "…using AngularJS", which the Skills line may not hold
            named = " ".join(f.text for f in facts.values())
            proven = {s.casefold() for f in facts.values() for s in f.skills}

            # "React.js" is React, "REST API" is REST APIs: the job's
            # spelling of a skill I have
            alike = {_alike(s) for s in skills | proven}

            def mine(skill: str) -> bool:
                return (
                    skill.casefold() in skills
                    or skill.casefold() in proven
                    or _alike(skill) in alike
                    or re.search(
                        rf"(?<!\w){re.escape(skill)}(?!\w)", named, re.IGNORECASE
                    )
                    is not None
                )

            foreign = [s for s in listed if not mine(s)]
            if foreign:
                raise ValueError(
                    f"skills not in the profile: {foreign}. List only skills "
                    "a fact names or "
                    "from the profile's Skills line"
                )
        return self


def _alike(skill: str) -> str:
    """A skill name without what spelling varies: case, ".js", spaces and
    punctuation, a plural "s", a version ("HTML5", "CSS3") and "ful"
    ("RESTful APIs" is REST APIs)."""
    return "".join(_words(skill))


# A word of a skill name that says no more than the rest of it: "REST APIs"
# is REST, "Web accessibility" is Accessibility
_FILLER = {"api", "apis", "web"}


def _words(skill: str) -> list[str]:
    """A skill name as the words that tell it apart: lower-case, ".js" off
    (only with its dot: AngularJS is not Angular), a version off ("HTML5",
    "OAuth 2.0"), "RESTful" as "rest", a plural "s" off."""
    name = re.sub(r"\.js\b", "", skill.casefold().strip())
    words = []
    for word in re.findall(r"[a-z0-9+#]+", name):
        word = re.sub(r"(?<=[a-z]{2})\d+$", "", word)
        if word.isdigit():
            continue
        word = "rest" if word == "restful" else word
        word = word.removesuffix("s") if len(word) > 3 else word
        words.append(word)
    return words


def _one_spelling(groups: list[SkillGroup], job_words: str) -> list[SkillGroup]:
    """One entry per skill however spelled: "REST" and "REST APIs", "OAuth"
    and "OAuth 2.0", "HTML" and "HTML5" are one skill listed twice, which a
    recruiter reads as padding. The job's spelling wins, else the longer
    name; it stays where the first spelling was. "React" and "React Native"
    stay apart: Native is a word of its own."""

    def key(skill: str) -> frozenset[str]:
        return frozenset(w for w in _words(skill) if w not in _FILLER)

    def in_job(skill: str) -> bool:
        return (
            re.search(rf"(?<!\w){re.escape(skill)}(?!\w)", job_words, re.IGNORECASE)
            is not None
        )

    chosen: dict[frozenset[str], str] = {}
    for group in groups:
        for skill in group.skills:
            k = key(skill)
            if not k:
                continue
            kept = chosen.get(k)
            if kept is None or (in_job(skill), len(skill)) > (in_job(kept), len(kept)):
                chosen[k] = skill
    placed: set[frozenset[str]] = set()
    out: list[SkillGroup] = []
    for group in groups:
        names: list[str] = []
        for skill in group.skills:
            k = key(skill)
            if not k:
                names.append(skill)
            elif k not in placed:
                placed.add(k)
                names.append(chosen[k])
        if names:
            out.append(SkillGroup(name=group.name, skills=names))
    return out


# A year as written in a role's dates ("March 2025", "2016-2018")
_YEAR = re.compile(r"\b(?:19|20)\d{2}\b")


def start_year(fact: ProfileFact) -> int | None:
    """The year a role started: the earliest year its text states."""
    years = [int(y) for y in _YEAR.findall(fact.text)]
    return min(years) if years else None


def oldest_role(facts: dict[int, ProfileFact]) -> int | None:
    """The role a resume may leave out: the one that started first, when
    there are others, it started before all of them, and it has ended (a
    current job is never left out)."""
    starts = sorted(
        (y, i)
        for i, f in facts.items()
        if f.kind == "role" and (y := start_year(f)) is not None
    )
    if len(starts) < 2 or starts[0][0] == starts[1][0]:
        return None
    oldest = starts[0][1]
    return None if _CURRENT.search(facts[oldest].text) else oldest


_CURRENT = re.compile(r"\b(?:present|current|now)\b", re.IGNORECASE)


def experience_years(
    facts: dict[int, ProfileFact], roles: set[int], year: int
) -> int | None:
    """Years from the first of these roles to this year; None if no role
    states a year."""
    starts = [y for i in roles if (y := start_year(facts[i])) is not None]
    return year - min(starts) if starts else None


# "10 years of experience", "8+ years of professional experience", "10
# years' experience": the total only. "5 years leading teams" is a claim
# like any other, checked against the facts it cites
_YEARS_CLAIM = re.compile(
    r"(\d+)\+?\s*(?:years|yrs)['\u2019]?\**\s+(?:of\s+)?(?:professional\s+)?experience\b",
    re.IGNORECASE,
)


def years_claimed(text: str) -> set[int]:
    return {int(n) for n in _YEARS_CLAIM.findall(text)}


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


# The posting's first characters: its role, team and requirements come
# first; what follows is mostly benefits and legal text, and costs tokens
POSTING_CHARS = 8_000


def posting_block(posting: str | None) -> str:
    """The posting as published, escaped, between <posting> tags; nothing
    without one."""
    if not posting or not posting.strip():
        return ""
    text = " ".join(posting[:POSTING_CHARS].split())
    return f"\n\n<posting>\n{clean(text)}\n</posting>"


def user_message(request: TailorResumeRequest, year: int | None = None) -> str:
    """The job and the profile, as assess-fit sends them: the same tags and
    escaping, so both tasks read my facts the same way; then my years of
    experience, counted here so the model doesn't do date sums; then the
    posting as published."""
    message = fit_message(
        AssessFitRequest(
            title=request.title,
            company=request.company,
            extraction=request.extraction,
            facts=request.facts,
            skills=request.skills,
            target_roles=request.target_roles,
        )
    )
    facts = {f.id: f for f in request.facts}
    roles = {i for i, f in facts.items() if f.kind == "role"}
    year = year or date.today().year
    every = experience_years(facts, roles, year)
    if every is not None:
        line = f"Years of experience: {every} with every role"
        oldest = oldest_role(facts)
        if oldest is not None:
            fewer = experience_years(facts, roles - {oldest}, year)
            line += f"; {fewer} without the oldest role [id {oldest}]"
        message = message.replace("</profile>", f"{line}\n</profile>")
    return message + posting_block(request.posting)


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
            "year": date.today().year,
            # Whose spelling of a skill wins (_one_spelling)
            "job_words": " ".join(
                [
                    request.title,
                    *(
                        s
                        for g in (
                            *request.extraction.must_have,
                            *request.extraction.nice_to_have,
                        )
                        for s in g
                    ),
                    (request.posting or "")[:POSTING_CHARS],
                ]
            ),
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
    tailored resume. Each role fact becomes a section with no bullets and
    each must-have an uncovered requirement, read back from the message, so
    the shape and the checks can be tried offline."""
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
    # The job's must-haves, read back from the message, none of them shown
    musts = message.partition("Must have:\n")[2].partition("\nNice to have:")[0]
    coverage = [
        Requirement(requirement=line[2:][:200], fact_ids=[])
        for line in musts.splitlines()
        if line.startswith("- ")
    ][:15]
    return TailoredResume(
        coverage=coverage,
        headline="Placeholder resume",
        summary=SummaryLine(
            text="Placeholder from the fake provider: no model tailored this resume.",
            fact_ids=[],
        ),
        skill_groups=[],
        experience=roles,
    ).model_dump_json()
