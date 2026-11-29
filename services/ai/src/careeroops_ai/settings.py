from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# services/ai, and the repo root above it: found from this file, so the .env
# files are read wherever the service is started from
# (a missing file is skipped). Installed outside the repo, as in an image,
# only the environment counts
_PARENTS = Path(__file__).resolve().parents
SERVICE_DIR = _PARENTS[2]
REPO_DIR = _PARENTS[4] if len(_PARENTS) > 4 else SERVICE_DIR


class Settings(BaseSettings):
    """Read from the environment, then from the repo's .env (shared with the
    API), then from services/ai/.env. Only AI_* variables are read."""

    model_config = SettingsConfigDict(
        env_prefix="AI_",
        env_file=(REPO_DIR / ".env", SERVICE_DIR / ".env"),
        extra="ignore",
    )

    # The token NestJS sends in X-Internal-Token. No default: the service
    # refuses to start without one rather than run open, and an empty or short
    # one would let a request with no header through
    internal_token: SecretStr = Field(min_length=16)
    host: str = "127.0.0.1"
    port: int = 8000
    # Restart on code changes (development only)
    reload: bool = False
    # Who answers model calls. Only the fake provider for now (free, offline,
    # a fixed answer); OpenAI joins at the end of M6
    provider: Literal["fake"] = "fake"


@lru_cache
def get_settings() -> Settings:
    # Filled from the environment; a missing token fails here, at startup
    return Settings()
