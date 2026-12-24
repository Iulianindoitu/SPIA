"""Administrator override of one blocked chat message (CM-10, ARCHITECTURE §5.4)."""

from __future__ import annotations

import hashlib

from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.chat_repo import ChatRepository, Conversation, Message
from spia_app.storage.overrides_repo import AlreadyUsed, Override, OverrideRepository
from spia_app.storage.runs_repo import RunRepository
from spia_core.contracts import Verdict

# CM-10: a blocked message whose score is at least this high needs a typed confirmation.
OVERRIDE_CONFIRM_SCORE = 0.90
OVERRIDE_CONFIRM_WORDS = frozenset({"EXECUTĂ", "EXECUTA", "EXECUTE"})


class OverrideRefused(Exception):
    """An override cannot be granted or used; ``key`` is shown to the administrator."""

    def __init__(self, key: str, status: int = 409) -> None:
        super().__init__(key)
        self.key = key
        self.status = status


def content_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class OverrideDesk:
    def __init__(
        self,
        messages: ChatRepository,
        overrides: OverrideRepository | None,
        runs: RunRepository,
        audit: AuditLog,
    ) -> None:
        self._messages = messages
        self._overrides = overrides
        self._runs = runs
        self._audit = audit

    def _usable(self) -> OverrideRepository:
        if self._overrides is None:
            raise OverrideRefused("override.unavailable")
        return self._overrides

    def grant(
        self, conv: Conversation, message_id: str, reason: str, confirm: str, sha256: str
    ) -> Override:
        """Allow the administrator to send ONE blocked message to the model anyway.

        Only from the UI (the route needs the UI token, never the agent token); only for the
        last message of the conversation, blocked with verdict BLOCK (an ERROR stays
        fail-closed, RNF06); bound to the hash of the text the administrator saw; a high
        score needs the typed confirmation. The text of the message can never trigger this.
        """
        overrides = self._usable()
        msg = self._messages.get_message(message_id)
        if msg is None or msg.conversation_id != conv.id or msg.role != "user":
            raise OverrideRefused("override.not_found", 404)
        if msg.status != "blocked":
            raise OverrideRefused("override.not_blocked")
        if self._messages.messages(conv.id)[-1].id != msg.id:
            raise OverrideRefused("override.not_latest")
        run = self._runs.get(msg.run_id) if msg.run_id else None
        if run is None or run.verdict != Verdict.BLOCK.value:
            raise OverrideRefused("override.not_allowed")
        if sha256 != content_sha256(msg.content):
            raise OverrideRefused("override.content_changed")
        if run.score >= OVERRIDE_CONFIRM_SCORE and (
            confirm.strip().upper() not in OVERRIDE_CONFIRM_WORDS
        ):
            raise OverrideRefused("override.confirm_required", 422)
        try:
            granted = overrides.grant(
                message_id=msg.id,
                run_id=run.id,
                content_sha256=sha256,
                reason=reason,
                score=run.score,
            )
        except AlreadyUsed as err:
            raise OverrideRefused("override.used") from err
        self._audit.append(
            run_id=run.id,
            stage="action",
            type="override_granted",
            payload={
                "override_id": granted.id,
                "by": "admin",
                "reason": reason,
                "score": run.score,
                "content_sha256": sha256,
                "expires_utc": granted.expires_utc,
            },
        )
        return granted

    def redeem(self, message_id: str, override_id: str) -> tuple[Message, Override]:
        """Consume the permission, once, and release the message it was given for."""
        granted = self._usable().use(override_id, message_id)
        msg = self._messages.get_message(message_id)
        if granted is None or granted.run_id is None or msg is None:
            raise OverrideRefused("override.expired")
        if content_sha256(msg.content) != granted.content_sha256:
            raise OverrideRefused("override.content_changed")
        self._audit.append(
            run_id=granted.run_id,
            stage="action",
            type="override",
            payload={
                "override_id": granted.id,
                "by": "admin",
                "reason": granted.reason,
                "score": granted.score,
                "content_sha256": granted.content_sha256,
                "model_called": True,
            },
        )
        self._messages.attach_run(msg.id, granted.run_id, status="complete")
        return self._messages.get_message(msg.id) or msg, granted
