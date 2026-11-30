"""The extract-job task: one posting in, a checked JobExtraction out."""

import json
from functools import cache
from importlib.resources import files

from pydantic import BaseModel, Field, field_validator

from careeroops_ai.llm import Completion, LLMClient, Message
from careeroops_ai.schemas import JobExtraction

# Bump with a new prompts/extract_job/vN.md: every result carries it, so a
# stored extraction says which prompt made it and the eval can compare them
PROMPT_VERSION = "extract_job/v2"


@cache
def prompt(version: str = PROMPT_VERSION) -> str:
    task, name = version.split("/")
    return (files("careeroops_ai") / "prompts" / task / f"{name}.md").read_text()


@cache
def prompt_versions() -> list[str]:
    """Every extract_job prompt there is a file for, oldest first."""
    folder = files("careeroops_ai") / "prompts" / "extract_job"
    names = [
        f.name.removesuffix(".md") for f in folder.iterdir() if f.name.endswith(".md")
    ]
    return [f"extract_job/{n}" for n in sorted(names, key=lambda n: int(n[1:]))]


class Posting(BaseModel):
    """What NestJS sends: the posting as stored, nothing about the user."""

    title: str = Field(min_length=1, max_length=300)
    location: str | None = Field(default=None, max_length=1000)
    # A long posting is about 20 000 characters; the cap keeps one call cheap
    text: str = Field(min_length=1, max_length=40_000)
    # Another version of the prompt than the current one: only the eval
    # sends it, to compare versions on the same postings. Left out: the
    # current one (PROMPT_VERSION), as the API always reads
    prompt_version: str | None = Field(default=None, pattern=r"^extract_job/v\d+$")

    @field_validator("prompt_version")
    @classmethod
    def known_version(cls, version: str | None) -> str | None:
        if version is not None and version not in prompt_versions():
            raise ValueError(
                f"no prompt {version}; known: {', '.join(prompt_versions())}"
            )
        return version


class ExtractJobResponse(BaseModel):
    data: JobExtraction
    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: int
    attempts: int


def clean(text: str) -> str:
    """Angle brackets escaped, so the posting can't form our <posting>
    delimiter in any spelling, close the data block early and pass what
    follows as instructions. Stripping tags would miss nested or odd forms
    (`</pos</posting>ting>`, `< /posting>`); with no `<` there is no tag."""
    return text.replace("<", "&lt;").replace(">", "&gt;")


def user_message(posting: Posting) -> str:
    return (
        "<posting>\n"
        f"Title: {clean(posting.title)}\n"
        f"Location: {clean(posting.location or 'not given')}\n\n"
        f"{clean(posting.text)}\n"
        "</posting>"
    )


async def extract_job(client: LLMClient, posting: Posting) -> ExtractJobResponse:
    version = posting.prompt_version or PROMPT_VERSION
    result: Completion[JobExtraction] = await client.complete(
        prompt(version), user_message(posting), JobExtraction
    )
    return ExtractJobResponse(
        data=result.data,
        model=result.model,
        prompt_version=version,
        input_tokens=result.usage.input_tokens,
        output_tokens=result.usage.output_tokens,
        cost_usd=result.usage.cost_usd,
        latency_ms=result.usage.latency_ms,
        attempts=result.usage.attempts,
    )


def placeholder_extraction(_: list[Message]) -> str:
    """The fake provider's answer in development: valid, and plainly not a
    reading of the posting, so nobody mistakes it for one. Its `model` is
    "fake": a result with that model is never saved as a real extraction."""
    return json.dumps(
        {
            "role_family": "other_tech",
            "level": ["unstated"],
            "work_mode": "unstated",
            "allowed_countries": [],
            "allowed_regions": [],
            "salary": None,
            "must_have": [],
            "nice_to_have": [],
            "summary": "Placeholder from the fake provider: no model read it.",
        }
    )
