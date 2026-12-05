"""Append-only audit log with a SHA-256 hash chain (RF21, RF23, RNF13, RNF15).

One writer at a time (a process-wide lock), so the chain order equals the insertion order.
Every payload is masked before it is hashed and stored.
"""

from __future__ import annotations

import json
import secrets
import threading
from pathlib import Path

from pydantic import BaseModel
from sqlalchemy import Engine, func, insert, select

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import event
from spia_core.audit import GENESIS, ChainedEvent, ChainReport, link, verify_chain
from spia_core.masking import Masker

KEY_FILE = "audit.key"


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

    def verify(self) -> ChainReport:
        """Recompute the whole chain (RNF13). Streams rows to keep memory flat."""
        with self._engine.connect() as conn:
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
            return verify_chain(chained)
