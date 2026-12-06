"""The agent token, kept between launches in the Windows Credential Manager (RNF12).

The UI token is new at every launch (only the window needs it). The agent token is
configured once in the agent's environment (SDK), so it must survive a restart; it is a
secret, so it lives in the OS keyring, never in a plain file or in the database.
"""

from __future__ import annotations

import logging

from spia_app.security import new_token

SERVICE = "SPIA"
NAME = "agent_token"
log = logging.getLogger(__name__)


def load_or_create_agent_token() -> str | None:
    """The persisted agent token, created on first use; None if no keyring is available."""
    try:
        import keyring
        from keyring.errors import KeyringError
    except ImportError:  # pragma: no cover - keyring is a dependency
        return None
    try:
        token = keyring.get_password(SERVICE, NAME)
        if not token:
            token = new_token()
            keyring.set_password(SERVICE, NAME, token)
        return token
    except (KeyringError, RuntimeError) as exc:
        log.warning("keyring unavailable (%s): the agent token changes at every launch", exc)
        return None
