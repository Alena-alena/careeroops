"""The parse-cv task: a CV in, a draft for my profile out (M7).

The draft is a suggestion only. NestJS stores every item as pending and I
confirm, edit or reject each one; nothing here touches the profile. The CV
is a document from outside, so its text is data: escaped and wrapped like
a posting (see extract.clean), and the model's only power is returning
JSON of the CvDraft shape.
"""

import asyncio
import base64
import binascii
import io
import logging
from functools import cache
from importlib.resources import files
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator
from pypdf import PdfReader

from careeroops_ai.extract import clean
from careeroops_ai.llm import Completion, LLMClient
from careeroops_ai.schemas import Strict

log = logging.getLogger(__name__)

PROMPT_VERSION = "parse_cv/v1"

# The same values the profile takes (apps/api profile.controller.ts and
# apps/web lib/profile.ts): a draft item must be one I could have typed
FactKind = Literal[
    "role", "project", "achievement", "education", "certification", "language"
]
SkillLevel = Literal["strong", "some", "learning"]
# The en dash is the profile's own spelling of the value
RoleLevel = Literal["Junior", "Mid", "Mid – Senior", "Senior", "Staff+"]  # noqa: RUF001

# A CV is a few pages; more than this is a book, or a scan gone wrong
MAX_PAGES = 15
MAX_CHARS = 60_000
# A CV with less text than this is a scan or an image: nothing to read
MIN_CHARS = 200
# The PDF as NestJS sends it, base64: 5 MB of file is about 6.7 MB of text
MAX_BASE64 = 7_000_000


class CvError(Exception):
    """A CV that can't be read. The endpoint answers 422 with the code, and
    no model is called: nothing is spent."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def cv_text(pdf: bytes) -> tuple[str, int]:
    """The text of a PDF CV, page after page, and its page count.

    pypdf reads the text layer a PDF exported from Word or Google Docs has.
    A scanned CV has only images: that is CV_NO_TEXT, not an empty draft.
    """
    try:
        reader = PdfReader(io.BytesIO(pdf))
        if reader.is_encrypted:
            raise CvError("CV_ENCRYPTED", "The PDF is password-protected")
        if len(reader.pages) > MAX_PAGES:
            raise CvError("CV_TOO_LONG", f"The PDF has more than {MAX_PAGES} pages")
        pages = [page.extract_text() or "" for page in reader.pages]
    except CvError:
        raise
    except Exception as err:
        # A broken or crafted file makes pypdf raise all kinds of errors
        # (PdfReadError, zlib, struct, IndexError, RecursionError...): any
        # of them is a file we can't read, never a 500
        log.warning("Unreadable PDF: %s: %s", type(err).__name__, err)
        raise CvError("CV_UNREADABLE", "The PDF couldn't be read") from err
    text = "\n\n".join(p.strip() for p in pages if p.strip())
    if len(text) < MIN_CHARS:
        raise CvError(
            "CV_NO_TEXT",
            "The PDF has almost no text: probably a scan. Export the CV "
            "from your editor as a PDF with text",
        )
    return text[:MAX_CHARS], len(pages)


class ExistingFact(Strict):
    id: int
    kind: FactKind
    text: str = Field(max_length=2_000)


class ParseCvRequest(Strict):
    """What NestJS sends: the file, and what the profile already has, so
    the model suggests only what's new instead of repeating it."""

    pdf_base64: str = Field(min_length=1, max_length=MAX_BASE64)
    existing_facts: list[ExistingFact] = Field(default_factory=list, max_length=300)
    existing_skills: list[str] = Field(default_factory=list, max_length=300)
    existing_roles: list[str] = Field(default_factory=list, max_length=50)
    # Read the file and say what reading it would cost, without the model
    dry_run: bool = False

    def pdf(self) -> bytes:
        try:
            return base64.b64decode(self.pdf_base64, validate=True)
        except (binascii.Error, ValueError) as err:
            raise CvError("CV_UNREADABLE", "The file isn't valid base64") from err


class DraftFact(Strict):
    kind: FactKind
    text: str = Field(
        max_length=600,
        description="One fact in the CV's own words, first person dropped: "
        '"Senior Frontend Engineer at Acme, 2021-2024"',
    )
    skills: list[str] = Field(
        max_length=12, description="Skills this fact shows, short names"
    )


class DraftSkill(Strict):
    name: str = Field(max_length=60)
    level: SkillLevel
    evidence: str = Field(
        max_length=200,
        description="Where the CV shows it, so I can check: a role or project",
    )


class DraftRole(Strict):
    title: str = Field(max_length=80)
    level: RoleLevel
    reason: str = Field(max_length=200)


class CvDraft(Strict):
    facts: list[DraftFact] = Field(max_length=60)
    skills: list[DraftSkill] = Field(max_length=60)
    roles: list[DraftRole] = Field(max_length=5)

    @model_validator(mode="after")
    def check_items(self) -> Self:
        if any(not f.text.strip() for f in self.facts):
            raise ValueError("a fact needs text")
        names = [s.name.strip().lower() for s in self.skills]
        if any(not n for n in names):
            raise ValueError("a skill needs a name")
        if len(set(names)) != len(names):
            raise ValueError("a skill is listed twice")
        return self


class ParseCvResponse(BaseModel):
    # Null on a dry run
    draft: CvDraft | None
    model: str
    prompt_version: str
    pages: int
    characters: int
    # What one attempt would cost with a long draft: a cautious upper
    # estimate to show before spending (a real call usually costs less)
    estimated_cost_usd: float
    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: int
    attempts: int


@cache
def prompt() -> str:
    task, name = PROMPT_VERSION.split("/")
    return (files("careeroops_ai") / "prompts" / task / f"{name}.md").read_text()


def user_message(text: str, request: ParseCvRequest) -> str:
    """The CV and what the profile already has. Both are data: the CV is a
    stranger's document as far as the model knows, and the profile text is
    mine but typed freely, so both are escaped."""
    facts = (
        "\n".join(f"- [{f.kind}] {clean(f.text)}" for f in request.existing_facts)
        or "(none)"
    )
    skills = ", ".join(clean(s) for s in request.existing_skills) or "(none)"
    roles = ", ".join(clean(r) for r in request.existing_roles) or "(none)"
    return (
        "<profile>\n"
        f"Facts already in the profile:\n{facts}\n\n"
        f"Skills already in the profile: {skills}\n"
        f"Target roles already in the profile: {roles}\n"
        "</profile>\n\n"
        f"<cv>\n{clean(text)}\n</cv>"
    )


# A draft is about this long: the estimate's output side
EXPECTED_OUTPUT_TOKENS = 2_500


def estimate(client: LLMClient, message: str) -> tuple[int, float]:
    """Input tokens (about 4 characters each) and the cost of one attempt
    with a typical draft. An estimate to show before I spend: the call
    reports the real figure."""
    input_tokens = (len(prompt()) + len(message)) // 4
    cost = client.adapter.price.cost(input_tokens, EXPECTED_OUTPUT_TOKENS)
    return input_tokens, cost


async def parse_cv(client: LLMClient, request: ParseCvRequest) -> ParseCvResponse:
    # pypdf's parsing is CPU-bound: in a thread, so other requests to this
    # service aren't held up while a long CV is read
    text, pages = await asyncio.to_thread(cv_text, request.pdf())
    message = user_message(text, request)
    input_estimate, estimated = estimate(client, message)
    if request.dry_run:
        return ParseCvResponse(
            draft=None,
            model=client.adapter.model,
            prompt_version=PROMPT_VERSION,
            pages=pages,
            characters=len(text),
            estimated_cost_usd=estimated,
            input_tokens=input_estimate,
            output_tokens=EXPECTED_OUTPUT_TOKENS,
            cost_usd=0,
            latency_ms=0,
            attempts=0,
        )
    result: Completion[CvDraft] = await client.complete(prompt(), message, CvDraft)
    return ParseCvResponse(
        draft=result.data,
        model=result.model,
        prompt_version=PROMPT_VERSION,
        pages=pages,
        characters=len(text),
        estimated_cost_usd=estimated,
        input_tokens=result.usage.input_tokens,
        output_tokens=result.usage.output_tokens,
        cost_usd=result.usage.cost_usd,
        latency_ms=result.usage.latency_ms,
        attempts=result.usage.attempts,
    )


def placeholder_draft(_: object) -> str:
    """The fake provider's draft in development: valid, and plainly not a
    reading of the CV, so nobody confirms it as one."""
    return CvDraft(
        facts=[
            DraftFact(
                kind="project",
                text="Placeholder from the fake provider: no model read this CV.",
                skills=[],
            )
        ],
        skills=[],
        roles=[],
    ).model_dump_json()
