from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# services/ai, and the repo root above it: found from this file, so the .env
# files are read wherever the service is started from
SERVICE_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = SERVICE_DIR.parents[1]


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


@lru_cache
def get_settings() -> Settings:
    # Filled from the environment; a missing token fails here, at startup
    return Settings()
