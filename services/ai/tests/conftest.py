import pytest

from careeroops_ai.settings import get_settings

TOKEN = "test-token"


@pytest.fixture(autouse=True)
def settings_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every test gets the same token, and none reads a local .env."""
    monkeypatch.setenv("AI_INTERNAL_TOKEN", TOKEN)
    monkeypatch.chdir("/")
    get_settings.cache_clear()


@pytest.fixture
def token() -> str:
    return TOKEN
