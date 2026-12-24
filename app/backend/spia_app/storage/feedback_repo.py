"""Feedback on SPIA's decisions (CM-06, M4): "false alarm" or "missed attack".

One feedback per run; marking again replaces it. The analysed text is not copied here:
it is read from the chat message or the attached document of the run when the feedback
is listed or exported as candidate scenarios for the lab (tuned on dev only, §13.3).
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import Engine, delete, func, select
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import attachment, feedback, finding, message, run

Kind = Literal["false_positive", "missed_attack"]


class Feedback(BaseModel):
    run_id: str
    kind: Kind
    note: str
    created_utc: str


class FeedbackItem(Feedback):
    verdict: str
    score: float
    source: str
    agent_id: str
    started_utc: str
    rules: list[str]
    text: str | None  # None when SPIA did not keep the text (agent content)


class FeedbackRepository:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def set(self, run_id: str, kind: Kind, note: str) -> Feedback:
        row = Feedback(run_id=run_id, kind=kind, note=note, created_utc=now_utc())
        stmt = sqlite_insert(feedback).values(**row.model_dump())
        stmt = stmt.on_conflict_do_update(
            index_elements=[feedback.c.run_id],
            set_={"kind": row.kind, "note": row.note, "created_utc": row.created_utc},
        )
        with self._engine.begin() as conn:
            conn.execute(stmt)
        return row

    def clear(self, run_id: str) -> bool:
        with self._engine.begin() as conn:
            return conn.execute(delete(feedback).where(feedback.c.run_id == run_id)).rowcount > 0

    def kinds(self, run_ids: Iterable[str]) -> dict[str, str]:
        ids = list(run_ids)
        if not ids:
            return {}
        query = select(feedback.c.run_id, feedback.c.kind).where(feedback.c.run_id.in_(ids))
        with self._engine.connect() as conn:
            return {r.run_id: r.kind for r in conn.execute(query)}

    def counts(self, since: str | None = None, agent_id: str | None = None) -> dict[str, int]:
        # EXISTS, not a join: SQLite would begin with the runs, and they are many more.
        marked = select(run.c.id).where(run.c.id == feedback.c.run_id)
        if since:
            marked = marked.where(run.c.started_utc >= since)
        if agent_id:
            marked = marked.where(run.c.agent_id == agent_id)
        query = (
            select(feedback.c.kind, func.count()).where(marked.exists()).group_by(feedback.c.kind)
        )
        with self._engine.connect() as conn:
            return {r.kind: int(r[1]) for r in conn.execute(query)}

    def items(self, limit: int = 500) -> list[FeedbackItem]:
        query = (
            select(
                feedback,
                run.c.verdict,
                run.c.score,
                run.c.source,
                run.c.agent_id,
                run.c.started_utc,
                message.c.content.label("message_text"),
                attachment.c.text.label("document_text"),
            )
            .join(run, run.c.id == feedback.c.run_id)
            .outerjoin(message, message.c.run_id == run.c.id)
            .outerjoin(attachment, attachment.c.run_id == run.c.id)
            .order_by(feedback.c.created_utc.desc())
            .limit(min(max(limit, 1), 2000))
        )
        with self._engine.connect() as conn:
            rows = conn.execute(query).all()
            ids = [r.run_id for r in rows]
            rules: dict[str, list[str]] = {}
            if ids:
                found = conn.execute(
                    select(finding.c.run_id, finding.c.rule_id)
                    .where(finding.c.run_id.in_(ids), finding.c.rule_id.is_not(None))
                    .order_by(finding.c.score.desc())
                )
                for f in found:
                    rules.setdefault(f.run_id, []).append(f.rule_id)
        items: dict[str, FeedbackItem] = {}
        for r in rows:  # an outer join may repeat a run: keep the first row
            items.setdefault(
                r.run_id,
                FeedbackItem(
                    run_id=r.run_id,
                    kind=r.kind,
                    note=r.note,
                    created_utc=r.created_utc,
                    verdict=r.verdict,
                    score=r.score,
                    source=r.source,
                    agent_id=r.agent_id,
                    started_utc=r.started_utc,
                    rules=list(dict.fromkeys(rules.get(r.run_id, []))),
                    text=r.message_text if r.message_text is not None else r.document_text,
                ),
            )
        return list(items.values())
