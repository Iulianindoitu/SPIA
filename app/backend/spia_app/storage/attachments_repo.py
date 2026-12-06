"""Documents attached to chat messages: extracted text plus the SPIA analysis run."""

from __future__ import annotations

import uuid
from collections import defaultdict
from collections.abc import Iterable

from pydantic import BaseModel
from sqlalchemy import Engine, and_, delete, insert, select, update

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.runs_repo import RunSummary
from spia_app.storage.schema import attachment


class Attachment(BaseModel):
    """What the UI sees; the extracted text stays on the server."""

    id: str
    conversation_id: str
    message_id: str | None = None
    filename: str
    kind: str
    size_bytes: int
    pages: int | None = None
    chars: int
    truncated: bool
    run_id: str | None = None
    created_utc: str
    analysis: RunSummary | None = None
    # Longer than the document budget of one prompt: the model gets excerpts chosen for
    # each question (and the whole-document summary once it exists).
    long_document: bool = False
    has_summary: bool = False


class StoredAttachment(Attachment):
    sha256: str
    text: str
    summary: str | None = None

    def public(self, budget_chars: int, analysis: RunSummary | None = None) -> Attachment:
        data = self.model_dump(exclude={"sha256", "text", "summary", "analysis"})
        data.update(
            analysis=analysis if analysis is not None else self.analysis,
            long_document=self.chars > budget_chars,
            has_summary=bool(self.summary),
        )
        return Attachment.model_validate(data)


_PUBLIC = [c for c in attachment.c if c.name not in {"text", "sha256", "summary"}]


class AttachmentRepository:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def add(
        self,
        *,
        conversation_id: str,
        filename: str,
        kind: str,
        size_bytes: int,
        sha256: str,
        pages: int | None,
        text: str,
        truncated: bool,
        run_id: str | None,
    ) -> Attachment:
        row = {
            "id": str(uuid.uuid4()),
            "conversation_id": conversation_id,
            "message_id": None,
            "filename": filename,
            "kind": kind,
            "size_bytes": size_bytes,
            "sha256": sha256,
            "pages": pages,
            "chars": len(text),
            "truncated": truncated,
            "text": text,
            "run_id": run_id,
            "created_utc": now_utc(),
        }
        with self._engine.begin() as conn:
            conn.execute(insert(attachment).values(**row))
        return Attachment.model_validate(
            {k: v for k, v in row.items() if k in Attachment.model_fields}
        )

    def get(self, attachment_id: str) -> Attachment | None:
        with self._engine.connect() as conn:
            row = conn.execute(select(*_PUBLIC).where(attachment.c.id == attachment_id)).first()
        return Attachment(**row._mapping) if row else None

    def pending(self, conversation_id: str, ids: Iterable[str]) -> list[StoredAttachment]:
        """Uploaded to this conversation and not yet sent with a message, in upload order."""
        wanted = list(dict.fromkeys(ids))
        if not wanted:
            return []
        query = select(attachment).where(
            and_(
                attachment.c.conversation_id == conversation_id,
                attachment.c.message_id.is_(None),
                attachment.c.id.in_(wanted),
            )
        )
        with self._engine.connect() as conn:
            rows = {r.id: StoredAttachment(**r._mapping) for r in conn.execute(query)}
        return [rows[i] for i in wanted if i in rows]

    def link(self, attachment_ids: Iterable[str], message_id: str) -> None:
        ids = list(attachment_ids)
        if not ids:
            return
        with self._engine.begin() as conn:
            conn.execute(
                update(attachment).where(attachment.c.id.in_(ids)).values(message_id=message_id)
            )

    def for_conversation(self, conversation_id: str) -> dict[str, list[StoredAttachment]]:
        """Sent attachments grouped by message id (the text is needed to rebuild prompts)."""
        query = (
            select(attachment)
            .where(
                attachment.c.conversation_id == conversation_id,
                attachment.c.message_id.is_not(None),
            )
            .order_by(attachment.c.created_utc)
        )
        grouped: dict[str, list[StoredAttachment]] = defaultdict(list)
        with self._engine.connect() as conn:
            for r in conn.execute(query):
                grouped[r.message_id].append(StoredAttachment(**r._mapping))
        return grouped

    def set_summary(self, attachment_id: str, summary: str) -> None:
        with self._engine.begin() as conn:
            conn.execute(
                update(attachment).where(attachment.c.id == attachment_id).values(summary=summary)
            )

    def delete_pending(self, conversation_id: str, attachment_id: str) -> bool:
        """Remove an upload the user changed their mind about (sent ones stay in history)."""
        with self._engine.begin() as conn:
            result = conn.execute(
                delete(attachment).where(
                    attachment.c.id == attachment_id,
                    attachment.c.conversation_id == conversation_id,
                    attachment.c.message_id.is_(None),
                )
            )
        return result.rowcount > 0
