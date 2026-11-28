import hmac
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status

from careeroops_ai.settings import Settings, get_settings


def require_internal_token(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_token: Annotated[str | None, Header()] = None,
) -> None:
    """Let a request through only with the shared token from NestJS.

    compare_digest takes the same time wherever the strings differ, so the
    response time doesn't give the token away one character at a time.
    """
    expected = settings.internal_token.get_secret_value().encode()
    given = (x_internal_token or "").encode()
    if not given or not hmac.compare_digest(given, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Missing or wrong token"},
        )
