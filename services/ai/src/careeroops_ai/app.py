from functools import lru_cache
from typing import Annotated

import openai
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from careeroops_ai.auth import require_internal_token
from careeroops_ai.cv import (
    CvError,
    ParseCvRequest,
    ParseCvResponse,
    parse_cv,
    placeholder_draft,
)
from careeroops_ai.extract import (
    ExtractJobResponse,
    Posting,
    extract_job,
    placeholder_extraction,
)
from careeroops_ai.fake import FakeAdapter
from careeroops_ai.fit import (
    AssessFitRequest,
    AssessFitResponse,
    assess_fit,
    placeholder_assessment,
)
from careeroops_ai.letter import (
    WriteLetterRequest,
    WriteLetterResponse,
    placeholder_letter,
    write_letter,
)
from careeroops_ai.llm import LLMClient, LLMError
from careeroops_ai.openai_adapter import OpenAIAdapter
from careeroops_ai.resume import (
    TailorResumeRequest,
    TailorResumeResponse,
    placeholder_resume,
    tailor_resume,
)
from careeroops_ai.settings import Settings, get_settings

app = FastAPI(title="CareerOops AI", version="0.1.0")

# Every task endpoint lives under /v1 and needs the internal token
v1 = APIRouter(prefix="/v1", dependencies=[Depends(require_internal_token)])


def build_client(settings: Settings) -> LLMClient:
    match settings.provider:
        case "fake":
            return LLMClient(
                FakeAdapter(
                    {
                        "JobExtraction": placeholder_extraction,
                        "CvDraft": placeholder_draft,
                        "FitAssessment": placeholder_assessment,
                        "TailoredResume": placeholder_resume,
                        "Letter": placeholder_letter,
                    }
                )
            )
        case "openai":
            key = settings.openai_api_key
            assert key is not None  # checked by Settings
            return LLMClient(
                OpenAIAdapter(
                    openai.AsyncOpenAI(
                        api_key=key.get_secret_value(),
                        timeout=settings.openai_timeout,
                        # No retries inside the SDK: two attempts of
                        # AI_OPENAI_TIMEOUT stay under the API's AI_TIMEOUT_MS
                        # (60 s), and a job that failed is tried again by the
                        # next extraction run
                        max_retries=0,
                    ),
                    model=settings.openai_model,
                    effort=settings.openai_effort,
                )
            )


@lru_cache
def _client() -> LLMClient:
    return build_client(get_settings())


def get_llm_client() -> LLMClient:
    """One client for the process (one HTTP connection pool); tests
    override this."""
    return _client()


@app.exception_handler(LLMError)
def llm_error(_: Request, err: LLMError) -> JSONResponse:
    """A failed model call is the service's upstream failing: 502, with what
    it spent so far, so NestJS logs the cost of failed calls too."""
    usage = err.usage
    return JSONResponse(
        status_code=502,
        content={
            "detail": {
                "code": err.code,
                "message": err.message,
                "input_tokens": usage.input_tokens if usage else 0,
                "output_tokens": usage.output_tokens if usage else 0,
                "cost_usd": usage.cost_usd if usage else 0,
                "attempts": usage.attempts if usage else 0,
            }
        },
    )


@app.get("/health")
def health() -> dict[str, str]:
    """Liveness for NestJS and docker compose: open, says nothing secret."""
    return {"status": "ok"}


@app.exception_handler(CvError)
def cv_error(_: Request, err: CvError) -> JSONResponse:
    """A CV that can't be read: the request's fault, and nothing spent."""
    return JSONResponse(
        status_code=422, content={"detail": {"code": err.code, "message": err.message}}
    )


@v1.post("/parse-cv")
async def parse_cv_route(
    request: ParseCvRequest, client: Annotated[LLMClient, Depends(get_llm_client)]
) -> ParseCvResponse:
    """Read a CV into a draft for the profile, with what the call cost.
    dry_run: read the file and say what the call would cost, without it."""
    return await parse_cv(client, request)


@v1.post("/tailor-resume")
async def tailor_resume_route(
    request: TailorResumeRequest, client: Annotated[LLMClient, Depends(get_llm_client)]
) -> TailorResumeResponse:
    """A resume for one job from my confirmed facts: each bullet with the facts
    it rests on, every number from them, and what the call cost. My name and
    contact are not sent. dry_run: say what the call would cost, without it."""
    return await tailor_resume(client, request)


@v1.post("/write-letter")
async def write_letter_route(
    request: WriteLetterRequest, client: Annotated[LLMClient, Depends(get_llm_client)]
) -> WriteLetterResponse:
    """A short cover letter and an experience summary for one job, from my
    confirmed facts, each with the facts it rests on, and what the call cost.
    dry_run: say what the call would cost, without it."""
    return await write_letter(client, request)


@v1.post("/assess-fit")
async def assess_fit_route(
    request: AssessFitRequest, client: Annotated[LLMClient, Depends(get_llm_client)]
) -> AssessFitResponse:
    """Judge how my confirmed profile fits one job: a verdict, the job's
    requirements each with the facts that show it, and what the call cost.
    dry_run: say what the call would cost, without it."""
    return await assess_fit(client, request)


@v1.post("/extract-job")
async def extract_job_route(
    posting: Posting, client: Annotated[LLMClient, Depends(get_llm_client)]
) -> ExtractJobResponse:
    """Read one posting into a JobExtraction, with what the call cost."""
    return await extract_job(client, posting)


app.include_router(v1)
