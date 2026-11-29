import pytest

from careeroops_ai.settings import get_settings

TOKEN = "test-token-0123456789"


@pytest.fixture(autouse=True)
def settings_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every test gets the same token; the environment wins over any .env."""
    monkeypatch.setenv("AI_INTERNAL_TOKEN", TOKEN)
    get_settings.cache_clear()


@pytest.fixture
def token() -> str:
    return TOKEN
