"""Conversations and messages of the protected chat (RF25)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import Engine, delete, func, insert, select, update

from spia_app.storage.schema import conversation, message

Role = Literal["user", "assistant"]
Status = Literal["complete", "streaming", "interrupted", "error", "blocked"]
TITLE_MAX = 60


def now_utc() -> str:
    """RFC 3339 UTC timestamp with milliseconds, e.g. 2026-12-05T14:02:11.123Z."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def make_title(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= TITLE_MAX else line[: TITLE_MAX - 1].rstrip() + "…"


class Conversation(BaseModel):
    id: str
    title: str
    model: str
    created_utc: str
    updated_utc: str
    message_count: int = 0


class Message(BaseModel):
    id: str
    conversation_id: str
    seq: int
    role: Role
    content: str
    status: Status
    model: str | None = None
    created_utc: str
    tokens_in: int | None = None
    tokens_out: int | None = None
    duration_ms: int | None = None
    error_key: str | None = None
    run_id: str | None = None


class ChatRepository:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    # conversations -----------------------------------------------------------------------
    def create_conversation(self, model: str, title: str = "") -> Conversation:
        conv = Conversation(
            id=str(uuid.uuid4()), title=title, model=model, created_utc=now_utc(), updated_utc=""
        )
        conv.updated_utc = conv.created_utc
        with self._engine.begin() as conn:
            conn.execute(insert(conversation).values(**conv.model_dump(exclude={"message_count"})))
        return conv

    def list_conversations(self) -> list[Conversation]:
        count = (
            select(func.count())
            .where(message.c.conversation_id == conversation.c.id)
            .scalar_subquery()
        )
        query = select(conversation, count.label("message_count")).order_by(
            conversation.c.updated_utc.desc()
        )
        with self._engine.connect() as conn:
            return [Conversation(**r._mapping) for r in conn.execute(query)]

    def get_conversation(self, conversation_id: str) -> Conversation | None:
        with self._engine.connect() as conn:
            row = conn.execute(
                select(conversation).where(conversation.c.id == conversation_id)
            ).first()
        return Conversation(**row._mapping) if row else None

    def update_conversation(
        self, conversation_id: str, *, title: str | None = None, model: str | None = None
    ) -> Conversation | None:
        values: dict[str, str] = {"updated_utc": now_utc()}
        if title is not None:
            values["title"] = title
        if model is not None:
            values["model"] = model
        with self._engine.begin() as conn:
            conn.execute(
                update(conversation).where(conversation.c.id == conversation_id).values(**values)
            )
        return self.get_conversation(conversation_id)

    def delete_conversation(self, conversation_id: str) -> bool:
        with self._engine.begin() as conn:
            result = conn.execute(delete(conversation).where(conversation.c.id == conversation_id))
        return result.rowcount > 0

    # messages ----------------------------------------------------------------------------
    def messages(self, conversation_id: str) -> list[Message]:
        query = (
            select(message)
            .where(message.c.conversation_id == conversation_id)
            .order_by(message.c.seq)
        )
        with self._engine.connect() as conn:
            return [Message(**r._mapping) for r in conn.execute(query)]

    def add_message(
        self,
        conversation_id: str,
        role: Role,
        content: str,
        status: Status = "complete",
        model: str | None = None,
    ) -> Message:
        ts = now_utc()
        msg_id = str(uuid.uuid4())
        with self._engine.begin() as conn:
            seq = conn.execute(
                select(func.coalesce(func.max(message.c.seq), 0) + 1).where(
                    message.c.conversation_id == conversation_id
                )
            ).scalar_one()
            conn.execute(
                insert(message).values(
                    id=msg_id,
                    conversation_id=conversation_id,
                    seq=seq,
                    role=role,
                    content=content,
                    status=status,
                    model=model,
                    created_utc=ts,
                )
            )
            conn.execute(
                update(conversation)
                .where(conversation.c.id == conversation_id)
                .values(updated_utc=ts)
            )
        return Message(
            id=msg_id,
            conversation_id=conversation_id,
            seq=seq,
            role=role,
            content=content,
            status=status,
            model=model,
            created_utc=ts,
        )

    def finish_message(
        self,
        message_id: str,
        *,
        content: str,
        status: Status,
        tokens_in: int | None = None,
        tokens_out: int | None = None,
        duration_ms: int | None = None,
        error_key: str | None = None,
    ) -> None:
        with self._engine.begin() as conn:
            conn.execute(
                update(message)
                .where(message.c.id == message_id)
                .values(
                    content=content,
                    status=status,
                    tokens_in=tokens_in,
                    tokens_out=tokens_out,
                    duration_ms=duration_ms,
                    error_key=error_key,
                )
            )

    def attach_run(self, message_id: str, run_id: str, *, status: Status | None = None) -> None:
        values: dict[str, str] = {"run_id": run_id}
        if status is not None:
            values["status"] = status
        with self._engine.begin() as conn:
            conn.execute(update(message).where(message.c.id == message_id).values(**values))

    def delete_message(self, message_id: str) -> bool:
        """Remove one message (a failed assistant answer that is being retried)."""
        with self._engine.begin() as conn:
            result = conn.execute(delete(message).where(message.c.id == message_id))
        return result.rowcount > 0

    def get_message(self, message_id: str) -> Message | None:
        with self._engine.connect() as conn:
            row = conn.execute(select(message).where(message.c.id == message_id)).first()
        return Message(**row._mapping) if row else None

    def mark_streaming_interrupted(self) -> int:
        """At startup: answers that were streaming when the app stopped become 'interrupted'."""
        with self._engine.begin() as conn:
            result = conn.execute(
                update(message).where(message.c.status == "streaming").values(status="interrupted")
            )
        return result.rowcount
