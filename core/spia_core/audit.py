"""Hash chain of the audit log (RNF13, ARCHITECTURE §8.1).

    h0 = SHA-256("SPIA-GENESIS-v1")
    hk = SHA-256( h(k-1) ‖ "\\n" ‖ canonical(event_k) )

``canonical`` is a deterministic JSON serialization (keys sorted, no whitespace, UTF-8),
a subset of RFC 8785 sufficient for the values SPIA stores (strings, integers, booleans,
null and floats rounded by the producer). Changing, inserting or deleting any event breaks
every following hash, which ``verify_chain`` detects.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from collections.abc import Iterable
from dataclasses import dataclass

GENESIS = hashlib.sha256(b"SPIA-GENESIS-v1").hexdigest()


def canonical(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def link(prev_hash: str, event: dict[str, object]) -> str:
    return hashlib.sha256(prev_hash.encode("ascii") + b"\n" + canonical(event)).hexdigest()


@dataclass(frozen=True)
class ChainedEvent:
    seq: int
    body: dict[str, object]  # everything that is hashed
    prev_hash: str
    hash: str


@dataclass(frozen=True)
class ChainReport:
    ok: bool
    checked: int
    first_bad_seq: int | None = None
    reason: str | None = None


def verify_chain(events: Iterable[ChainedEvent], start_hash: str = GENESIS) -> ChainReport:
    expected_prev = start_hash
    checked = 0
    for ev in events:
        if ev.prev_hash != expected_prev:
            return ChainReport(False, checked, ev.seq, "broken_link")
        if link(ev.prev_hash, ev.body) != ev.hash:
            return ChainReport(False, checked, ev.seq, "hash_mismatch")
        expected_prev = ev.hash
        checked += 1
    return ChainReport(True, checked)


# ---- signed checkpoints ---------------------------------------------------------------------
# The chain has no key: whoever can write to the database can recompute all of it. A checkpoint
# is an HMAC-SHA256 over (seq, hash of that event), made with a key kept outside the database,
# so a recomputed chain no longer matches the checkpoints already made.


def key_id(key: bytes) -> str:
    """Public name of a signing key (tells which key made a checkpoint, reveals nothing)."""
    return hashlib.sha256(b"SPIA-AUDIT-KEY-ID\n" + key).hexdigest()[:16]


def checkpoint_mac(key: bytes, seq: int, event_hash: str, created_utc: str) -> str:
    body = {"v": 1, "seq": seq, "hash": event_hash, "created_utc": created_utc}
    return hmac.new(key, b"SPIA-CHECKPOINT-v1\n" + canonical(body), hashlib.sha256).hexdigest()


def checkpoint_ok(key: bytes, seq: int, event_hash: str, created_utc: str, mac: str) -> bool:
    return hmac.compare_digest(checkpoint_mac(key, seq, event_hash, created_utc), mac)
