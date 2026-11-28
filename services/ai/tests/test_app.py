from pathlib import Path

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from careeroops_ai.app import app
from careeroops_ai.auth import require_internal_token
from careeroops_ai.settings import Settings


def test_health_is_open() -> None:
    response = TestClient(app).get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def guarded() -> TestClient:
    """A route behind the same dependency as /v1."""
    test_app = FastAPI()

    @test_app.get("/secret", dependencies=[Depends(require_internal_token)])
    def secret() -> dict[str, bool]:
        return {"ok": True}

    return TestClient(test_app)


def test_token_lets_the_request_through(token: str) -> None:
    response = guarded().get("/secret", headers={"X-Internal-Token": token})
    assert response.status_code == 200


def test_no_token_is_401() -> None:
    response = guarded().get("/secret")
    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "UNAUTHORIZED"


def test_wrong_token_is_401(token: str) -> None:
    for wrong in ["wrong", token + "x", token[:-1], ""]:
        response = guarded().get("/secret", headers={"X-Internal-Token": wrong})
        assert response.status_code == 401, wrong


def test_non_ascii_token_is_401_not_500() -> None:
    response = guarded().get("/secret", headers={b"X-Internal-Token": "токен".encode()})
    assert response.status_code == 401


def test_a_short_or_empty_token_setting_refuses_to_start(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for weak in ["", "short"]:
        monkeypatch.setenv("AI_INTERNAL_TOKEN", weak)
        with pytest.raises(ValidationError):
            Settings()


def test_settings_find_the_repo_env_from_any_directory() -> None:
    files = Settings.model_config["env_file"]
    assert isinstance(files, tuple)
    assert all(Path(f).is_absolute() for f in files)
    assert (Path(files[0]).parent / "pnpm-workspace.yaml").exists()
