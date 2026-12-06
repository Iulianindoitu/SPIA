"""Append-only audit log with a SHA-256 hash chain (RF21, RF23, RNF13, RNF15).

One writer at a time (a process-wide lock), so the chain order equals the insertion order.
Every payload is masked before it is hashed and stored.
"""

from __future__ import annotations

import json
import secrets
import threading
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from sqlalchemy import Engine, func, insert, select

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import event
from spia_core.audit import GENESIS, ChainedEvent, ChainReport, link, verify_chain
from spia_core.masking import Masker

KEY_FILE = "audit.key"
RETENTION_ANCHOR = "retention_anchor"
NO_DELETE_TRIGGER = (
    "CREATE TRIGGER event_no_delete BEFORE DELETE ON event "
    "BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END"
)


class AuditStorage(BaseModel):
    events: int
    oldest_utc: str | None
    approx_bytes: int


class RetentionResult(BaseModel):
    deleted: int
    anchor_seq: int | None


def load_or_create_key(data_dir: Path) -> bytes:
    """Per-installation masking key (HMAC), created on first start."""
    path = data_dir / KEY_FILE
    if path.is_file():
        return path.read_bytes()
    data_dir.mkdir(parents=True, exist_ok=True)
    key = secrets.token_bytes(32)
    path.write_bytes(key)
    return key


class AuditEvent(BaseModel):
    seq: int
    run_id: str | None
    run_seq: int
    stage: str
    type: str
    ts_utc: str
    duration_us: int | None
    payload: dict[str, object]
    hash: str


class AuditLog:
    def __init__(self, engine: Engine, masker: Masker) -> None:
        self._engine = engine
        self._masker = masker
        self._lock = threading.Lock()

    @property
    def masker(self) -> Masker:
        return self._masker

    def append(
        self,
        *,
        run_id: str | None,
        stage: str,
        type: str,
        payload: dict[str, object] | None = None,
        duration_us: int | None = None,
    ) -> int:
        masked = self._masker.mask_obj(payload or {})
        assert isinstance(masked, dict)  # noqa: S101 - mask_obj keeps the shape
        with self._lock, self._engine.begin() as conn:
            prev = conn.execute(select(event.c.hash).order_by(event.c.seq.desc()).limit(1))
            prev_hash = prev.scalar_one_or_none() or GENESIS
            run_seq = 1
            if run_id is not None:
                run_seq += conn.execute(
                    select(func.count()).where(event.c.run_id == run_id)
                ).scalar_one()
            body = self._body(run_id, run_seq, stage, type, now_utc(), duration_us, masked)
            result = conn.execute(
                insert(event).values(
                    run_id=run_id,
                    run_seq=run_seq,
                    stage=stage,
                    type=type,
                    ts_utc=body["ts_utc"],
                    duration_us=duration_us,
                    payload_json=json.dumps(masked, ensure_ascii=False, sort_keys=True),
                    prev_hash=prev_hash,
                    hash=link(prev_hash, body),
                )
            )
            seq = result.inserted_primary_key
            return int(seq[0]) if seq else 0

    @staticmethod
    def _body(
        run_id: str | None,
        run_seq: int,
        stage: str,
        type: str,
        ts_utc: str,
        duration_us: int | None,
        payload: dict[str, object],
    ) -> dict[str, object]:
        return {
            "run_id": run_id,
            "run_seq": run_seq,
            "stage": stage,
            "type": type,
            "ts_utc": ts_utc,
            "duration_us": duration_us,
            "payload": payload,
        }

    def events(self, run_id: str) -> list[AuditEvent]:
        query = select(event).where(event.c.run_id == run_id).order_by(event.c.seq)
        with self._engine.connect() as conn:
            return [
                AuditEvent(**{**r._mapping, "payload": json.loads(r.payload_json)})
                for r in conn.execute(query)
            ]

    # ---- retention (RF43, ARCHITECTURE §8.2) ------------------------------------------------

    def storage(self) -> AuditStorage:
        with self._engine.connect() as conn:
            count, oldest, size = conn.execute(
                select(
                    func.count(),
                    func.min(event.c.ts_utc),
                    func.coalesce(func.sum(func.length(event.c.payload_json) + 256), 0),
                )
            ).one()
        return AuditStorage(events=int(count), oldest_utc=oldest, approx_bytes=int(size))

    def apply_retention(self, cutoff_utc: str) -> RetentionResult:
        """Delete the events older than ``cutoff_utc`` without breaking the chain.

        An anchor event is appended first (it is itself chained), recording the hash of the
        last deleted event; verification then starts from it. Events newer than the cutoff
        are never touched (RF43). The append-only triggers are lifted only inside this one
        transaction and restored before it commits.
        """
        with self._engine.connect() as conn:
            last = conn.execute(
                select(event.c.seq, event.c.hash, event.c.ts_utc)
                .where(event.c.ts_utc < cutoff_utc)
                .order_by(event.c.seq.desc())
                .limit(1)
            ).first()
            if last is None:
                return RetentionResult(deleted=0, anchor_seq=None)
            # Keep the prefix rule: never delete past an event that is still inside the period.
            first_kept = conn.execute(
                select(func.min(event.c.seq)).where(event.c.ts_utc >= cutoff_utc)
            ).scalar_one_or_none()
            through = last.seq if first_kept is None else min(last.seq, first_kept - 1)
            if through < 1:
                return RetentionResult(deleted=0, anchor_seq=None)
            row = conn.execute(
                select(event.c.hash, func.count(), func.min(event.c.ts_utc))
                .where(event.c.seq <= through)
                .group_by()
            ).first()
            boundary = conn.execute(
                select(event.c.hash, event.c.ts_utc).where(event.c.seq == through)
            ).one()
        count = int(row[1]) if row else 0
        anchor = self.append(
            run_id=None,
            stage="audit",
            type=RETENTION_ANCHOR,
            payload={
                "deleted_through_seq": through,
                "deleted_count": count,
                "last_deleted_hash": boundary.hash,
                "oldest_deleted_utc": row[2] if row else None,
                "newest_deleted_utc": boundary.ts_utc,
                "cutoff_utc": cutoff_utc,
            },
        )
        with self._lock, self._engine.begin() as conn:
            conn.exec_driver_sql("DROP TRIGGER IF EXISTS event_no_delete")
            conn.execute(event.delete().where(event.c.seq <= through))
            conn.exec_driver_sql(NO_DELETE_TRIGGER)
        return RetentionResult(deleted=count, anchor_seq=anchor)

    def _start_hash(self, conn: Any, first_seq: int, first_prev: str) -> str | None:
        """Where verification starts: genesis, or the newest anchor that vouches for the cut."""
        if first_prev == GENESIS:
            return GENESIS
        anchors = conn.execute(
            select(event.c.payload_json)
            .where(event.c.stage == "audit", event.c.type == RETENTION_ANCHOR)
            .order_by(event.c.seq.desc())
        )
        for (payload_json,) in anchors:
            p = json.loads(payload_json)
            if (
                p.get("last_deleted_hash") == first_prev
                and p.get("deleted_through_seq") == first_seq - 1
            ):
                return first_prev
        return None  # events were removed without an anchor: tampering

    def verify(self) -> ChainReport:
        """Recompute the whole chain (RNF13). Streams rows to keep memory flat."""
        with self._engine.connect() as conn:
            first = conn.execute(
                select(event.c.seq, event.c.prev_hash).order_by(event.c.seq).limit(1)
            ).first()
            start = GENESIS if first is None else self._start_hash(conn, first.seq, first.prev_hash)
            if start is None:
                return ChainReport(False, 0, first.seq if first else None, "missing_anchor")
            rows = conn.execution_options(stream_results=True).execute(
                select(event).order_by(event.c.seq)
            )
            chained = (
                ChainedEvent(
                    seq=r.seq,
                    body=self._body(
                        r.run_id,
                        r.run_seq,
                        r.stage,
                        r.type,
                        r.ts_utc,
                        r.duration_us,
                        json.loads(r.payload_json),
                    ),
                    prev_hash=r.prev_hash,
                    hash=r.hash,
                )
                for r in rows
            )
            return verify_chain(chained, start_hash=start)
