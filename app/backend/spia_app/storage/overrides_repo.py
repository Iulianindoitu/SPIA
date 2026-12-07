"""Administrator overrides of blocked chat messages (CM-10, ARCHITECTURE §5.4).

An override is granted for ONE message, bound to the SHA-256 of its exact text, expires
after a few minutes and can be used once: ``grant`` creates it, ``use`` consumes it
atomically (a single UPDATE guarded by ``used_utc IS NULL`` and the expiry).
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta

from pydantic import BaseModel
from sqlalchemy import Engine, delete, insert, select, update
from sqlalchemy.exc import IntegrityError

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import override

TTL = timedelta(minutes=5)


class AlreadyUsed(Exception):
    """The message was already sent once through an override."""


class Override(BaseModel):
    id: str
    message_id: str
    run_id: str | None
    content_sha256: str
    reason: str
    score: float
    created_utc: str
    expires_utc: str
    used_utc: str | None


def _stamp(moment: datetime) -> str:
    """Same format as ``now_utc`` (sorts correctly as text)."""
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class OverrideRepository:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def grant(
        self, *, message_id: str, run_id: str | None, content_sha256: str, reason: str, score: float
    ) -> Override:
        """A fresh override for ``message_id``; an unused earlier one is replaced."""
        now = datetime.now(UTC)
        row = Override(
            id=str(uuid.uuid4()),
            message_id=message_id,
            run_id=run_id,
            content_sha256=content_sha256,
            reason=reason,
            score=score,
            created_utc=_stamp(now),
            expires_utc=_stamp(now + TTL),
            used_utc=None,
        )
        try:
            with self._engine.begin() as conn:
                conn.execute(
                    delete(override).where(
                        override.c.message_id == message_id, override.c.used_utc.is_(None)
                    )
                )
                conn.execute(insert(override).values(**row.model_dump()))
        except IntegrityError as err:  # UNIQUE(message_id): a used override remains
            raise AlreadyUsed(message_id) from err
        return row

    def use(self, override_id: str, message_id: str) -> Override | None:
        """Consume the override once, if it belongs to ``message_id`` and has not expired."""
        now = now_utc()
        with self._engine.begin() as conn:
            done = conn.execute(
                update(override)
                .where(
                    override.c.id == override_id,
                    override.c.message_id == message_id,
                    override.c.used_utc.is_(None),
                    override.c.expires_utc > now,
                )
                .values(used_utc=now)
            )
            if done.rowcount != 1:
                return None
            found = conn.execute(select(override).where(override.c.id == override_id)).first()
        return Override(**found._mapping) if found else None

    def used_for(self, message_ids: Iterable[str]) -> dict[str, Override]:
        """The overrides actually used, by message id (shown in the conversation)."""
        ids = list(message_ids)
        if not ids:
            return {}
        query = select(override).where(
            override.c.message_id.in_(ids), override.c.used_utc.is_not(None)
        )
        with self._engine.connect() as conn:
            return {r.message_id: Override(**r._mapping) for r in conn.execute(query)}
