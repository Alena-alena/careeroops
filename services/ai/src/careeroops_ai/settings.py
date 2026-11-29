from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import Field, SecretStr, model_validator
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
    # Who answers model calls: fake (free, offline, a fixed placeholder) or
    # openai (decision 009)
    provider: Literal["fake", "openai"] = "fake"
    # OpenAI, used only with provider=openai. The key of a separate project
    # with its own monthly limit; never logged (SecretStr)
    openai_api_key: SecretStr | None = None
    openai_model: str = "gpt-6-luna"
    # How hard the model thinks before answering. Reasoning tokens are
    # billed as output: extraction needs little of it
    openai_effort: Literal["none", "low", "medium", "high"] = "low"
    # Seconds per attempt. LLMClient makes at most two, which must stay under
    # the API's AI_TIMEOUT_MS (60 s) together
    openai_timeout: float = Field(default=25, gt=0)

    @model_validator(mode="after")
    def check_provider(self) -> Self:
        if self.provider == "openai":
            if not self.openai_api_key or not self.openai_api_key.get_secret_value():
                raise ValueError("AI_PROVIDER=openai needs AI_OPENAI_API_KEY")
            # Imported here: the fake provider needs no SDK at startup
            from careeroops_ai.openai_adapter import PRICES

            if self.openai_model not in PRICES:
                raise ValueError(
                    f"AI_OPENAI_MODEL={self.openai_model} has no price in "
                    "openai_adapter.PRICES, so its cost couldn't be counted"
                )
        return self


@lru_cache
def get_settings() -> Settings:
    # Filled from the environment; a missing token fails here, at startup
    return Settings()
