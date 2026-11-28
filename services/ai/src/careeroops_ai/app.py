from fastapi import APIRouter, Depends, FastAPI

from careeroops_ai.auth import require_internal_token

app = FastAPI(title="CareerOops AI", version="0.1.0")

# Every task endpoint lives under /v1 and needs the internal token; the
# extraction endpoint joins it in the next step of M6
v1 = APIRouter(prefix="/v1", dependencies=[Depends(require_internal_token)])


@app.get("/health")
def health() -> dict[str, str]:
    """Liveness for NestJS and docker compose: open, says nothing secret."""
    return {"status": "ok"}


app.include_router(v1)
