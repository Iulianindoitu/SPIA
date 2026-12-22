"""The agent token, kept between launches in the Windows Credential Manager (RNF12).

The UI token is new at every launch (only the window needs it). The agent token is
configured once in the agent's environment (SDK), so it must survive a restart; it is a
secret, so it lives in the OS keyring, never in a plain file or in the database.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from pathlib import Path
from typing import Protocol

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


# ---- signing key of the audit log -----------------------------------------------------------


class Vault(Protocol):
    def get(self, name: str) -> str | None: ...
    def set(self, name: str, value: str) -> None: ...


class KeyringVault:
    """One Credential Manager entry per value. Each has its own service name: ``keyring``
    moves the other entries around when several user names share one service."""

    def __init__(self, scope: str) -> None:
        self._scope = scope

    def get(self, name: str) -> str | None:
        import keyring

        return keyring.get_password(f"{SERVICE} audit {name} {self._scope}", name)

    def set(self, name: str, value: str) -> None:
        import keyring

        keyring.set_password(f"{SERVICE} audit {name} {self._scope}", name, value)


class MemoryVault:
    """For tests and SPIA_SECRETS=memory: nothing persists."""

    def __init__(self) -> None:
        self._data: dict[str, str] = {}

    def get(self, name: str) -> str | None:
        return self._data.get(name)

    def set(self, name: str, value: str) -> None:
        self._data[name] = value


def audit_scope(data_dir: Path) -> str:
    """Each data folder has its own log, so its own key."""
    return hashlib.sha256(str(data_dir.resolve()).lower().encode()).hexdigest()[:16]


class AuditSigner:
    """The HMAC key and the newest signed position ("head"), both outside the database.

    The head is what makes a truncated log visible: deleting the last events together with
    their checkpoints leaves a valid chain, but not one that contains the head.
    """

    def __init__(self, vault: Vault) -> None:
        self._vault = vault
        stored = vault.get("key")
        if stored is None:
            stored = secrets.token_hex(32)
            vault.set("key", stored)
        self.key = bytes.fromhex(stored)

    def head(self) -> tuple[int, str] | None:
        raw = self._vault.get("head")
        if raw is None:
            return None
        seq, _, event_hash = raw.partition(":")
        return int(seq), event_hash

    def set_head(self, seq: int, event_hash: str) -> None:
        self._vault.set("head", f"{seq}:{event_hash}")


def make_audit_signer(data_dir: Path, *, use_keyring: bool) -> AuditSigner | None:
    """None if no credential store is available: the log then says it is not signed."""
    if not use_keyring:
        return AuditSigner(MemoryVault())
    try:
        from keyring.errors import KeyringError
    except ImportError:  # pragma: no cover - keyring is a dependency
        return None
    try:
        return AuditSigner(KeyringVault(audit_scope(data_dir)))
    except (KeyringError, RuntimeError, OSError, ValueError) as exc:
        log.warning("keyring unavailable (%s): the audit log is not signed", type(exc).__name__)
        return None
