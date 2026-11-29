from functools import lru_cache
from typing import Annotated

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
from careeroops_ai.settings import Settings, get_settings

app = FastAPI(title="CareerOops AI", version="0.1.0")

# Every task endpoint lives under /v1 and needs the internal token
v1 = APIRouter(prefix="/v1", dependencies=[Depends(require_internal_token)])


@lru_cache
def llm_client(provider: str) -> LLMClient:
    match provider:
        case "fake":
            return LLMClient(FakeAdapter(placeholder_extraction))
    raise ValueError(f"Unknown provider {provider!r}")


def get_llm_client(settings: Annotated[Settings, Depends(get_settings)]) -> LLMClient:
    """One client per provider for the process; tests override this."""
    return llm_client(settings.provider)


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
