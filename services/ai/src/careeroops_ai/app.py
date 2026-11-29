from functools import lru_cache
from typing import Annotated

import openai
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from careeroops_ai.auth import require_internal_token
from careeroops_ai.extract import (
    ExtractJobResponse,
    Posting,
    extract_job,
    placeholder_extraction,
)
from careeroops_ai.fake import FakeAdapter
from careeroops_ai.llm import LLMClient, LLMError
from careeroops_ai.openai_adapter import OpenAIAdapter
from careeroops_ai.settings import Settings, get_settings

app = FastAPI(title="CareerOops AI", version="0.1.0")

# Every task endpoint lives under /v1 and needs the internal token
v1 = APIRouter(prefix="/v1", dependencies=[Depends(require_internal_token)])


def build_client(settings: Settings) -> LLMClient:
    match settings.provider:
        case "fake":
            return LLMClient(FakeAdapter(placeholder_extraction))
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


@v1.post("/extract-job")
async def extract_job_route(
    posting: Posting, client: Annotated[LLMClient, Depends(get_llm_client)]
) -> ExtractJobResponse:
    """Read one posting into a JobExtraction, with what the call cost."""
    return await extract_job(client, posting)


app.include_router(v1)
