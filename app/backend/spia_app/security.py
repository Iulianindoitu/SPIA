"""Access tokens for the local API.

The UI token is generated at every launch and handed only to the desktop window
(see spia_app.desktop), so other local processes cannot call admin routes.
The separate agent token (SDK) is introduced in stage 6.
"""

from __future__ import annotations

import hmac
import secrets
from typing import Annotated, Any

from fastapi import Depends, Header, HTTPException, Request, status

# The page may load and contact only this service; no inline script, no eval, no framing.
# React sets inline styles through the DOM API, which style-src does not restrict.
CSP = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ]
)
SECURITY_HEADERS = (
    (b"content-security-policy", CSP.encode()),
    (b"x-content-type-options", b"nosniff"),
    (b"referrer-policy", b"no-referrer"),
)


class SecurityHeaders:
    """Adds the headers to every response. Plain ASGI: SSE streams are not buffered."""

    def __init__(self, app: Any) -> None:
        self._app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        async def with_headers(message: Any) -> None:
            if message["type"] == "http.response.start":
                message = {**message, "headers": [*message.get("headers", []), *SECURITY_HEADERS]}
            await send(message)

        await self._app(scope, receive, with_headers if scope["type"] == "http" else send)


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
