"""Append-only audit log with a SHA-256 hash chain (RF21, RF23, RNF13, RNF15).

One writer thread, which takes the events in the order they were given, so the chain order
equals the order of the calls, whichever thread they come from. Every payload is masked before
it is hashed and stored.
"""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel
from sqlalchemy import Engine, func, insert, select

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import audit_checkpoint, event
from spia_app.tokens import AuditSigner
from spia_core.audit import (
    GENESIS,
    ChainedEvent,
    ChainReport,
    checkpoint_mac,
    checkpoint_ok,
    key_id,
    link,
    verify_chain,
)
from spia_core.masking import Masker

log = logging.getLogger(__name__)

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


class SignatureReport(BaseModel):
    """The checkpoints, judged separately from the chain.

    ``none``: nothing signed yet. ``unavailable``: no credential store, the log is not signed.
    ``unknown_key``: made with a key this account does not have, so nothing can be said.
    """

    state: Literal["valid", "invalid", "none", "unavailable", "unknown_key"]
    checkpoints: int = 0
    signed_through_seq: int | None = None
    unsigned_events: int = 0  # newer than the last checkpoint: only the chain covers them
    first_bad_seq: int | None = None
    reason: Literal["bad_mac", "hash_mismatch", "missing_event", "truncated"] | None = None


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
    def __init__(
        self,
        engine: Engine,
        masker: Masker,
        signer: AuditSigner | None = None,
        checkpoint_every: int = 100,
    ) -> None:
        self._engine = engine
        self._masker = masker
        self._signer = signer
        self._every = checkpoint_every
        self._signed_seq: int | None = None  # newest checkpoint; read on first use
        self._last_seq: int | None = None  # newest event; read on first use
        self._lock = threading.Lock()
        self._writer = ThreadPoolExecutor(max_workers=1, thread_name_prefix="spia-audit")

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
        """Returns when the event is on disk."""
        return self._submit(run_id, stage, type, payload, duration_us).result()

    async def append_async(
        self,
        *,
        run_id: str | None,
        stage: str,
        type: str,
        payload: dict[str, object] | None = None,
        duration_us: int | None = None,
    ) -> int:
        """``append`` for async code: the event loop goes on meanwhile. The event has its place
        in the chain from the call itself and is written even if the caller is cancelled."""
        written = self._submit(run_id, stage, type, payload, duration_us)
        return await asyncio.shield(asyncio.wrap_future(written))

    def _submit(
        self,
        run_id: str | None,
        stage: str,
        type: str,
        payload: dict[str, object] | None,
        duration_us: int | None,
    ) -> Future[int]:
        return self._writer.submit(self._write, run_id, stage, type, payload, duration_us)

    def _write(
        self,
        run_id: str | None,
        stage: str,
        type: str,
        payload: dict[str, object] | None,
        duration_us: int | None,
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
            inserted = result.inserted_primary_key
            seq = int(inserted[0]) if inserted else 0
        self._last_seq = seq
        self._checkpoint_if_due(seq)
        return seq

    def last_seq(self) -> int:
        """The newest event, from memory: only this process writes the log."""
        if self._last_seq is None:
            with self._engine.connect() as conn:
                newest = conn.execute(select(func.max(event.c.seq))).scalar() or 0
            with self._lock:  # an event written meanwhile is newer
                self._last_seq = max(newest, self._last_seq or 0)
        return self._last_seq

    # ---- signed checkpoints (RNF13) ---------------------------------------------------------

    def _checkpoint_if_due(self, seq: int) -> None:
        if self._signer is None or (
            self._signed_seq is not None and seq - self._signed_seq < self._every
        ):
            return
        try:
            with self._lock:
                if self._signed_seq is None:
                    self._signed_seq = self._last_signed()
                due = seq - self._signed_seq >= self._every
            if due:
                self.checkpoint()
        except Exception:
            # The event itself is stored; the missing signature shows up in the verification
            # as unsigned events, and the next event tries again.
            log.exception("audit checkpoint failed")

    def _last_signed(self) -> int:
        with self._engine.connect() as conn:
            return conn.execute(select(func.max(audit_checkpoint.c.seq))).scalar() or 0

    def checkpoint(self) -> int | None:
        """Sign the newest event; returns its seq, or None if there was nothing new to sign."""
        if self._signer is None:
            return None
        with self._lock, self._engine.connect() as conn:
            # FULL: the signed events must be on disk before the head leaves the database,
            # otherwise a power cut would look like a truncated log.
            conn.exec_driver_sql("PRAGMA synchronous=FULL")
            try:
                newest = conn.execute(
                    select(event.c.seq, event.c.hash).order_by(event.c.seq.desc()).limit(1)
                ).first()
                last = conn.execute(select(func.max(audit_checkpoint.c.seq))).scalar() or 0
                if newest is None or newest.seq <= last:
                    return None
                created = now_utc()
                conn.execute(
                    insert(audit_checkpoint).values(
                        seq=newest.seq,
                        event_hash=newest.hash,
                        created_utc=created,
                        key_id=key_id(self._signer.key),
                        mac=checkpoint_mac(self._signer.key, newest.seq, newest.hash, created),
                    )
                )
                conn.commit()
                self._signed_seq = int(newest.seq)
                # The head never moves over a log that lost it: a truncated or replaced log
                # must stay visible, whatever is written afterwards.
                if self._head_problem(conn, self._signer.head()) is None:
                    self._signer.set_head(newest.seq, newest.hash)
                return int(newest.seq)
            finally:
                conn.rollback()
                conn.exec_driver_sql("PRAGMA synchronous=NORMAL")

    @staticmethod
    def _head_problem(conn: Any, head: tuple[int, str] | None) -> int | None:
        """The head's seq if the log no longer contains that exact event."""
        if head is None:
            return None
        stored = conn.execute(select(event.c.hash).where(event.c.seq == head[0])).scalar()
        return None if stored == head[1] else head[0]

    def verify_signatures(self) -> SignatureReport:
        """Check every checkpoint against its key and against the event it signed."""
        if self._signer is None:
            return SignatureReport(state="unavailable")
        try:
            head = self._signer.head()  # first: checkpoints made meanwhile are only newer
        except Exception:
            log.exception("audit head unreadable")
            return SignatureReport(state="unavailable")
        key, own = self._signer.key, key_id(self._signer.key)
        with self._engine.connect() as conn:
            first = conn.execute(select(func.min(event.c.seq))).scalar()
            rows = conn.execute(
                select(audit_checkpoint, event.c.hash.label("stored"))
                .select_from(
                    audit_checkpoint.outerjoin(event, event.c.seq == audit_checkpoint.c.seq)
                )
                .order_by(audit_checkpoint.c.seq)
            ).all()
            signed = max((r.seq for r in rows if r.key_id == own), default=None)
            report = SignatureReport(
                state="none",
                checkpoints=len(rows),
                signed_through_seq=signed,
                unsigned_events=conn.execute(
                    select(func.count()).where(event.c.seq > (signed or 0))
                ).scalar_one(),
            )

            def bad(seq: int, reason: str) -> SignatureReport:
                return SignatureReport.model_validate(
                    {
                        **report.model_dump(),
                        "state": "invalid",
                        "first_bad_seq": seq,
                        "reason": reason,
                    }
                )

            for r in rows:
                if r.key_id == own and not checkpoint_ok(
                    key, r.seq, r.event_hash, r.created_utc, r.mac
                ):
                    return bad(r.seq, "bad_mac")
                if first is not None and r.seq < first:
                    continue  # removed by retention, which signs its anchor before deleting
                if r.stored is None:
                    return bad(r.seq, "missing_event")
                if r.stored != r.event_hash:
                    return bad(r.seq, "hash_mismatch")
            lost = self._head_problem(conn, head)
            if lost is not None:
                return bad(lost, "truncated")
        if any(r.key_id != own for r in rows):
            report.state = "unknown_key"
        elif rows:
            report.state = "valid"
        return report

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
        self.checkpoint()  # the anchor is signed before anything is deleted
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
