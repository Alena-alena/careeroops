"""The write-letter task: one job and my confirmed profile in, the texts I
ask for out (either or both):

- cover_letter: why this role, how I would be useful in it and who I am,
  with no greeting or sign-off, to paste where a form asks for one;
- experience_summary: three or four sentences for the forms that ask to
  "summarise your experience".

The model gets what tailor-resume gets (the job as read, my facts with their
ids, my skills, target roles and years of experience) and the posting as
published, for what the letter says about the role. The texts are read
as my own words, so code checks what the prompt asks: every fact id cited is
one I sent, each text cites at least one, no number appears that its facts
don't state (the years of experience no more than my roles add up to), and
there is no greeting, sign-off or markdown. An answer that breaks a rule
goes back once with the reason, and is refused if the model repeats it.
"""

import logging
import re
from datetime import date
from functools import cache
from importlib.resources import files
from typing import Literal, Self

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from careeroops_ai.extract import clean
from careeroops_ai.fit import MAX_FACTS, ProfileFact, ProfileSkill, TargetRole
from careeroops_ai.llm import Completion, LLMClient, Message
from careeroops_ai.resume import (
    _FACT_LINE,
    TailorResumeRequest,
    experience_years,
    numbers,
    years_claimed,
)
from careeroops_ai.resume import user_message as resume_message
from careeroops_ai.schemas import JobExtraction, Strict

log = logging.getLogger(__name__)

PROMPT_VERSION = "write_letter/v3"

Part = Literal["cover_letter", "experience_summary"]
PARTS: tuple[Part, ...] = ("cover_letter", "experience_summary")


@cache
def prompt(version: str = PROMPT_VERSION) -> str:
    task, name = version.split("/")
    return (files("careeroops_ai") / "prompts" / task / f"{name}.md").read_text()


@cache
def prompt_versions() -> list[str]:
    folder = files("careeroops_ai") / "prompts" / "write_letter"
    names = [
        f.name.removesuffix(".md") for f in folder.iterdir() if f.name.endswith(".md")
    ]
    return [f"write_letter/{n}" for n in sorted(names, key=lambda n: int(n[1:]))]


class WriteLetterRequest(Strict):
    """What NestJS sends: the job as read, and my confirmed profile."""

    title: str = Field(min_length=1, max_length=300)
    company: str | None = Field(default=None, max_length=300)
    extraction: JobExtraction
    facts: list[ProfileFact] = Field(max_length=MAX_FACTS)
    skills: list[ProfileSkill] = Field(default_factory=list, max_length=300)
    target_roles: list[TargetRole] = Field(default_factory=list, max_length=20)
    # The posting as published, for what the letter says about the role
    # and the company: the reading above holds only its gist
    posting: str | None = Field(default=None, max_length=20_000)
    # What to write: either text or both
    parts: list[Part] = Field(default=list(PARTS), min_length=1, max_length=2)
    dry_run: bool = False
    prompt_version: str | None = Field(default=None, pattern=r"^write_letter/v\d+$")

    @field_validator("prompt_version")
    @classmethod
    def known_version(cls, version: str | None) -> str | None:
        if version is not None and version not in prompt_versions():
            raise ValueError(
                f"no prompt {version}; known: {', '.join(prompt_versions())}"
            )
        return version


class LetterText(Strict):
    text: str = Field(max_length=2_400, description="Plain text, no markdown")
    fact_ids: list[int] = Field(
        max_length=12, description="Ids of the profile facts this text rests on"
    )


class Letter(Strict):
    # Null for a text not asked for
    cover_letter: LetterText | None
    experience_summary: LetterText | None

    @model_validator(mode="after")
    def check_grounding(self, info: ValidationInfo) -> Self:
        context = info.context or {}
        facts: dict[int, ProfileFact] | None = context.get("facts")
        year: int = context.get("year") or date.today().year
        # Names a text may use with their digits: "OAuth 2.0", "amCharts 5"
        # from the Skills line, the job's own title and company
        names: str = context.get("names") or ""
        # Without the request (a response read back, the placeholder): the
        # texts present are the ones asked for
        asked: list[str] = context.get("parts") or [
            p for p in PARTS if getattr(self, p) is not None
        ]
        if not asked:
            raise ValueError("no text written: write the ones asked for")
        for where, part, most_chars in (
            ("cover_letter", self.cover_letter, 2_000),
            ("experience_summary", self.experience_summary, 1_500),
        ):
            if where not in asked:
                if part is not None:
                    raise ValueError(f"{where} wasn't asked for: leave it null")
                continue
            if part is None:
                raise ValueError(f"{where} is missing: write it")
            text = part.text.strip()
            if not text:
                raise ValueError(f"{where} is empty")
            if len(text) > most_chars:
                raise ValueError(
                    f"{where} has {len(text)} characters: keep it under {most_chars}"
                )
            if "**" in text or re.search(r"^\s*[-*#]\s", text, re.MULTILINE):
                raise ValueError(
                    f"{where} uses markdown: write plain text, it is pasted into a form"
                )
            if hedge := _HEDGE.search(text):
                raise ValueError(
                    f'{where} says "{hedge.group(0)}": name a skill plainly '
                    "where a fact shows it in use, or leave it out"
                )
            if _GREETING.search(text) or _SIGN_OFF.search(text):
                raise ValueError(
                    f"{where} has a greeting or a sign-off: start with the "
                    "first sentence about the person, end with the last one"
                )
            if facts is None:
                continue
            ids = part.fact_ids
            if not ids:
                raise ValueError(f"{where} cites no fact: cite the facts it uses")
            if len(set(ids)) != len(ids):
                raise ValueError(f"{where} lists a fact id twice")
            unknown = [i for i in ids if i not in facts]
            if unknown:
                log.warning("Unknown fact ids %s in %s", unknown, where)
                raise ValueError(
                    f"{where} cites fact ids that aren't in the profile: "
                    f"{unknown}. Use only ids from <profile>"
                )
            roles = {i for i, f in facts.items() if f.kind == "role"}
            most = experience_years(facts, roles, year)
            claimed = years_claimed(text)
            too_many = sorted(n for n in claimed if most is None or n > most)
            if too_many:
                raise ValueError(
                    f"{where} claims {too_many[0]} years of experience; the "
                    f"profile's roles add up to {most or 0}"
                )
            # Numbers come from the cited facts, or from any role fact (the
            # dates and the span of a role)
            source = " ".join(facts[i].text for i in {*ids, *roles} if i in facts)
            invented = (
                numbers(text) - numbers(f"{source} {names}") - {str(n) for n in claimed}
            )
            if invented:
                raise ValueError(
                    f"{where} has numbers its facts don't state: "
                    f"{', '.join(sorted(invented))}. Use only numbers from the "
                    "facts it cites, or leave them out"
                )
        return self


# Doubt about a skill, or its level copied from the Skills line: a
# recruiter reads it as "doesn't really know it"
_HEDGE = re.compile(
    r"\b(?:some|basic|limited|beginner|working) (?:experience|knowledge|"
    r"exposure|familiarity)\b|\bfamiliar(?:ity)? with\b|\bexposure to\b|"
    r"\((?:some|learning|strong)\)",
    re.IGNORECASE,
)

# "Dear Hiring Manager," / "Hello team" at the start; "Best regards" and the
# like at the end: the form already has both, or needs neither
_GREETING = re.compile(r"^\s*(?:dear|hello|hi|hey|greetings|to whom)\b", re.IGNORECASE)
_SIGN_OFF = re.compile(
    r"\b(?:sincerely|best regards|kind regards|regards|best wishes|yours "
    r"(?:truly|faithfully)|thank you for (?:your )?(?:time|consideration))\W*$",
    re.IGNORECASE,
)


class WriteLetterResponse(BaseModel):
    # Null on a dry run
    letter: Letter | None
    model: str
    prompt_version: str
    estimated_cost_usd: float
    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: int
    attempts: int


# The posting's first characters: its role, team and company come first;
# what follows is mostly benefits and legal text, and costs tokens
POSTING_CHARS = 8_000


def user_message(request: WriteLetterRequest, year: int | None = None) -> str:
    """The job and the profile exactly as tailor-resume sends them, years of
    experience included; then the posting as published, escaped, and which
    texts to write."""
    message = resume_message(
        TailorResumeRequest(
            title=request.title,
            company=request.company,
            extraction=request.extraction,
            facts=request.facts,
            skills=request.skills,
            target_roles=request.target_roles,
        ),
        year,
    )
    if request.posting and request.posting.strip():
        text = " ".join(request.posting[:POSTING_CHARS].split())
        message += f"\n\n<posting>\n{clean(text)}\n</posting>"
    return message + f"\n\nWrite: {', '.join(p for p in PARTS if p in request.parts)}"


_WRITE = re.compile(r"^Write: (.+)$", re.MULTILINE)


# Two short texts: well under a resume
EXPECTED_OUTPUT_TOKENS = 1_600


async def write_letter(
    client: LLMClient, request: WriteLetterRequest
) -> WriteLetterResponse:
    message = user_message(request)
    version = request.prompt_version or PROMPT_VERSION
    input_estimate = (len(prompt(version)) + len(message)) // 4
    expected = EXPECTED_OUTPUT_TOKENS * len(request.parts) // len(PARTS)
    estimated = client.adapter.price.cost(input_estimate, expected)
    if request.dry_run:
        return WriteLetterResponse(
            letter=None,
            model=client.adapter.model,
            prompt_version=version,
            estimated_cost_usd=estimated,
            input_tokens=input_estimate,
            output_tokens=expected,
            cost_usd=0,
            latency_ms=0,
            attempts=0,
        )
    result: Completion[Letter] = await client.complete(
        prompt(version),
        message,
        Letter,
        context={
            "parts": request.parts,
            "facts": {f.id: f for f in request.facts},
            "year": date.today().year,
            "names": " ".join(
                [request.title, request.company or ""]
                + [s.name for s in request.skills]
            ),
        },
    )
    return WriteLetterResponse(
        letter=result.data,
        model=result.model,
        prompt_version=version,
        estimated_cost_usd=estimated,
        input_tokens=result.usage.input_tokens,
        output_tokens=result.usage.output_tokens,
        cost_usd=result.usage.cost_usd,
        latency_ms=result.usage.latency_ms,
        attempts=result.usage.attempts,
    )


def placeholder_letter(messages: list[Message]) -> str:
    """The fake provider's answer in development: valid, and plainly not
    written for the job. Both texts cite the first fact the message holds,
    so the checks pass offline."""
    message = messages[1]["content"] if len(messages) > 1 else ""
    ids = [
        int(m.group(1))
        for line in message.splitlines()
        if (m := _FACT_LINE.match(line))
    ][:1]
    asked = m.group(1).split(", ") if (m := _WRITE.search(message)) else PARTS
    note = LetterText(
        text="Placeholder from the fake provider: no model wrote this text.",
        fact_ids=ids,
    )
    return Letter(
        cover_letter=note if "cover_letter" in asked else None,
        experience_summary=note if "experience_summary" in asked else None,
    ).model_dump_json()
