"""Access tokens for the local API.

The UI token is generated at every launch and handed only to the desktop window
(via the pywebview JS bridge), so other local processes cannot call admin routes.
The separate agent token (SDK) is introduced in stage 6.
"""

from __future__ import annotations

import hmac
import secrets
from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request, status

TOKEN_BYTES = 32  # 256 bits


def new_token() -> str:
    return secrets.token_urlsafe(TOKEN_BYTES)


def _bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, value = authorization.partition(" ")
    if scheme.lower() != "bearer" or not value:
        return None
    return value.strip()


def require_ui_token(
    request: Request,
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    expected: str = request.app.state.ui_token
    supplied = _bearer(authorization)
    if supplied is None or not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid_token",
            headers={"WWW-Authenticate": "Bearer"},
        )


UiAuth = Annotated[None, Depends(require_ui_token)]


def require_agent_token(
    request: Request,
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    """Agent routes (SDK) use their own token: an agent can never call admin routes such as
    approvals, so a hijacked agent cannot approve its own actions (ARCHITECTURE §5.4)."""
    expected: str = request.app.state.agent_token
    supplied = _bearer(authorization)
    if supplied is None or not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid_token",
            headers={"WWW-Authenticate": "Bearer"},
        )


AgentAuth = Annotated[None, Depends(require_agent_token)]
