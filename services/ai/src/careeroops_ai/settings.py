from functools import lru_cache

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from the environment, then from the repo's .env (shared with the
    API), then from services/ai/.env. Only AI_* variables are read."""

    model_config = SettingsConfigDict(
        env_prefix="AI_", env_file=("../../.env", ".env"), extra="ignore"
    )

    # The token NestJS sends in X-Internal-Token. No default: the service
    # refuses to start without one rather than run open
    internal_token: SecretStr
    host: str = "127.0.0.1"
    port: int = 8000
    # Restart on code changes (development only)
    reload: bool = False


@lru_cache
def get_settings() -> Settings:
    # Filled from the environment; a missing token fails here, at startup
    return Settings()
